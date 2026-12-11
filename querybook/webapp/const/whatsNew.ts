// Features new to Athena, with the date each one shipped. Wrap the feature's
// UI in <WhatsNew feature="..."> (ui/WhatsNew). While "Show what's new" is on
// in the user menu, it gets a dashed outline for NEW_FOR_DAYS days. After
// that the marker draws nothing, and the entry and wrapper can be removed.
export const WHATS_NEW = {
    'pursuit-themes': '2026-12-09',
    'metrics-dictionary': '2026-12-11',
} as const;

export type WhatsNewFeature = keyof typeof WHATS_NEW;

export const NEW_FOR_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export function isFeatureNew(
    feature: WhatsNewFeature,
    now = Date.now()
): boolean {
    return now - Date.parse(WHATS_NEW[feature]) < NEW_FOR_DAYS * DAY_MS;
}

export function hasNewFeatures(now = Date.now()): boolean {
    return (Object.keys(WHATS_NEW) as WhatsNewFeature[]).some((feature) =>
        isFeatureNew(feature, now)
    );
}
