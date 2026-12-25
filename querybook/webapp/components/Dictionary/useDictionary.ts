import { useCallback, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';

import { useResource } from 'hooks/useResource';
import { IStoreState } from 'redux/store/types';
import { DictionaryResource } from 'resource/dictionary';
import { IResource } from 'resource/types';

// The sidebar lists and the pages are siblings, so a save tells everything
// showing dictionary entries to refetch.
const listeners = new Set<() => unknown>();

export function notifyDictionaryChanged() {
    listeners.forEach((refetch) => refetch());
}

// useResource, refetched after every dictionary save.
export function useDictionaryResource<T>(resource: IResource<T>) {
    const result = useResource(resource);
    const { forceFetch } = result;

    useEffect(() => {
        listeners.add(forceFetch);
        return () => {
            listeners.delete(forceFetch);
        };
    }, [forceFetch]);

    return result;
}

export function useDictionary(environmentId: number) {
    const getDictionary = useCallback(
        () => DictionaryResource.getDictionary(environmentId),
        [environmentId]
    );
    return useDictionaryResource(getDictionary);
}

// An admin can look at Athena the way everyone else sees it. Kept for the
// browser tab only, so a new tab starts as an admin again.
const VIEWER_KEY = 'athena-see-as-viewer';
const viewerListeners = new Set<() => void>();

function readSeeAsViewer() {
    try {
        return window.sessionStorage.getItem(VIEWER_KEY) === '1';
    } catch {
        return false;
    }
}

export function setSeeAsViewer(on: boolean) {
    try {
        if (on) {
            window.sessionStorage.setItem(VIEWER_KEY, '1');
        } else {
            window.sessionStorage.removeItem(VIEWER_KEY);
        }
    } catch {
        // No storage: the choice can't be kept, so nothing changes
        return;
    }
    viewerListeners.forEach((listener) => listener());
}

export function useSeeAsViewer() {
    const [on, setOn] = useState(readSeeAsViewer);
    useEffect(() => {
        const listener = () => setOn(readSeeAsViewer());
        viewerListeners.add(listener);
        return () => {
            viewerListeners.delete(listener);
        };
    }, []);
    return on;
}

export function useIsAdmin() {
    return useSelector(
        (state: IStoreState) => state.user.myUserInfo.isAdmin as boolean
    );
}

// Only admins edit the dictionary. The server checks this too.
export function useCanEdit() {
    const isAdmin = useIsAdmin();
    const seeAsViewer = useSeeAsViewer();
    return isAdmin && !seeAsViewer;
}
