import { useCallback, useEffect } from 'react';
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

// Only admins edit the dictionary. The server checks this too.
export function useCanEdit() {
    return useSelector(
        (state: IStoreState) => state.user.myUserInfo.isAdmin as boolean
    );
}
