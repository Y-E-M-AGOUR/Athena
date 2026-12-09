import userReducer from 'redux/user/reducer';

// The reducer saves settings to browser storage, which jsdom doesn't have.
jest.mock('lib/local-store', () => ({
    __esModule: true,
    default: { set: jest.fn(), get: jest.fn() },
}));

function receiveSettings(userSetting: Record<string, string>) {
    return userReducer(undefined, {
        type: '@@user/RECEIVE_USER_SETTING',
        payload: { userSetting, environmentId: 1 },
    });
}

test('a theme saved before it was removed falls back to the default', () => {
    const state = receiveSettings({ theme: 'lush' });
    expect(state.computedSettings['theme']).toBe('pursuit-light');
    expect(document.body.className).toBe('');
});

test('a saved theme that still exists is applied', () => {
    const state = receiveSettings({ theme: 'graphite' });
    expect(state.computedSettings['theme']).toBe('graphite');
    expect(document.body.className).toBe('graphite-theme');
});

test('settings whose options are filled in at runtime keep their value', () => {
    const state = receiveSettings({ default_environment: '2' });
    expect(state.computedSettings['default_environment']).toBe('2');
});
