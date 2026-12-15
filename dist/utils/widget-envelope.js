export function buildWidgetEnvelope(f) {
    return JSON.stringify({
        lumira: { version: 1, platform: f.platform },
        model: f.model,
        cwd: f.cwd,
        context_window: f.contextWindow ?? null,
        cost: f.cost ?? null,
        git: { branch: f.gitBranch ?? null },
    });
}
//# sourceMappingURL=widget-envelope.js.map