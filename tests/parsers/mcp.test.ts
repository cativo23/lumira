import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { homedir } from 'node:os';
import { getMcpInfo, type McpReader } from '../../src/parsers/mcp.js';
import { MAX_READ_BYTES } from '../../src/utils/bounded-read.js';

function makeReader(files: Record<string, string>): McpReader {
  return {
    existsSync: (p: string) => p in files,
    readFileSync: (p: string) => {
      if (!(p in files)) throw new Error(`readFileSync called for unregistered path: ${p}`);
      return files[p]!;
    },
  };
}

describe('getMcpInfo', () => {
  it('returns null when no .mcp.json files exist', () => {
    expect(getMcpInfo('/project', makeReader({}))).toBeNull();
  });

  it('reads servers from cwd .mcp.json', () => {
    const reader = makeReader({
      '/project/.mcp.json': JSON.stringify({
        mcpServers: { 'my-server': { command: 'node', args: ['server.js'] } },
      }),
    });
    const result = getMcpInfo('/project', reader);
    expect(result).not.toBeNull();
    expect(result!.servers).toHaveLength(1);
    expect(result!.servers[0].name).toBe('my-server');
    expect(result!.servers[0].status).toBe('ok');
  });

  it('deduplicates servers across files', () => {
    const content = JSON.stringify({ mcpServers: { 'shared-server': { command: 'node' } } });
    const reader = makeReader({
      '/project/.mcp.json': content,
      [`${homedir()}/.claude/.mcp.json`]: content, // homedir() matches what getMcpInfo uses
    });
    const result = getMcpInfo('/project', reader);
    expect(result!.servers).toHaveLength(1);
  });

  it('handles malformed JSON gracefully', () => {
    const reader = makeReader({ '/project/.mcp.json': 'not valid json' });
    expect(getMcpInfo('/project', reader)).toBeNull();
  });

  it('handles missing mcpServers key', () => {
    const reader = makeReader({
      '/project/.mcp.json': JSON.stringify({ other: 'data' }),
    });
    expect(getMcpInfo('/project', reader)).toBeNull();
  });

  it('ignores mcpServers when it is an array (not a plain object)', () => {
    const reader = makeReader({
      '/project/.mcp.json': JSON.stringify({ mcpServers: ['server1', 'server2'] }),
    });
    expect(getMcpInfo('/project', reader)).toBeNull();
  });

  it('ignores mcpServers when it is a string', () => {
    const reader = makeReader({
      '/project/.mcp.json': JSON.stringify({ mcpServers: 'server1' }),
    });
    expect(getMcpInfo('/project', reader)).toBeNull();
  });

  it('ignores mcpServers when it is null', () => {
    const reader = makeReader({
      '/project/.mcp.json': JSON.stringify({ mcpServers: null }),
    });
    expect(getMcpInfo('/project', reader)).toBeNull();
  });
});

describe('getMcpInfo default reader', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'lumira-mcp-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it('ignores a .mcp.json larger than the read cap', () => {
    const servers: Record<string, unknown> = {};
    for (let i = 0; i < 12000; i++) servers[`server-${i}`] = { command: 'node' };
    const text = JSON.stringify({ mcpServers: servers });
    expect(text.length).toBeGreaterThan(MAX_READ_BYTES);
    writeFileSync(join(dir, '.mcp.json'), text);
    const names = getMcpInfo(dir)?.servers.map(s => s.name) ?? [];
    expect(names.some(n => n.startsWith('server-'))).toBe(false);
  });

  it('still reads a normal .mcp.json from disk', () => {
    writeFileSync(join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { a: { command: 'x' } } }));
    expect(getMcpInfo(dir)?.servers.map(s => s.name)).toContain('a');
  });
});
