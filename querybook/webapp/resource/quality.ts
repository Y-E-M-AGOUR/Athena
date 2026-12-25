import {
    IFixPreview,
    IQualityCheck,
    IQualityCheckDetail,
    IQualityChecks,
    IQualityCheckValues,
    IQualityRun,
    IRecordEdit,
    ISuggestedFixes,
    RecordValue,
} from 'const/quality';
import ds from 'lib/datasource';

export const QualityResource = {
    get: (environmentId: number) =>
        ds.fetch<IQualityChecks>('/quality/', {
            environment_id: environmentId,
        }),
    getCheck: (environmentId: number, checkId: number) =>
        ds.fetch<IQualityCheckDetail>(`/quality/check/${checkId}/`, {
            environment_id: environmentId,
        }),
    create: (environmentId: number, values: IQualityCheckValues) =>
        ds.save<IQualityCheck>('/quality/check/', {
            environment_id: environmentId,
            values,
        }),
    update: (
        environmentId: number,
        checkId: number,
        values: Partial<IQualityCheckValues>
    ) =>
        ds.update<IQualityCheck>(`/quality/check/${checkId}/`, {
            environment_id: environmentId,
            values,
        }),
    remove: (environmentId: number, checkId: number) =>
        ds.delete(`/quality/check/${checkId}/`, {
            environment_id: environmentId,
        }),
    importChecks: (environmentId: number, checks: unknown) =>
        ds.save<{ count: number }>('/quality/import/', {
            environment_id: environmentId,
            checks,
        }),
    run: (environmentId: number, checkId: number) =>
        ds.save<IQualityRun>(`/quality/check/${checkId}/run/`, {
            environment_id: environmentId,
        }),
    // With no changes, the record's values as they are now
    previewFix: (
        environmentId: number,
        checkId: number,
        keyValue: RecordValue,
        changes: Record<string, string> = {},
        reason = ''
    ) =>
        ds.save<IFixPreview>(`/quality/check/${checkId}/fix/preview/`, {
            environment_id: environmentId,
            key_value: keyValue,
            changes,
            reason,
        }),
    saveFix: (
        environmentId: number,
        checkId: number,
        keyValue: RecordValue,
        changes: Record<string, string>,
        reason: string,
        // What each changed field held when the record was opened
        seen: Record<string, string | null>
    ) =>
        ds.save<{ edits: IRecordEdit[]; run: IQualityRun }>(
            `/quality/check/${checkId}/fix/`,
            {
                environment_id: environmentId,
                key_value: keyValue,
                changes,
                reason,
                seen,
            }
        ),
    // Saves the fix the latest run suggests for each flagged record
    saveSuggested: (environmentId: number, checkId: number, reason: string) =>
        ds.save<ISuggestedFixes>(`/quality/check/${checkId}/fix/suggested/`, {
            environment_id: environmentId,
            reason,
        }),
    // Notes that the team was told. With send, Athena posts to Slack first
    alert: (environmentId: number, checkId: number, send: boolean) =>
        ds.save<IQualityCheck>(`/quality/check/${checkId}/alert/`, {
            environment_id: environmentId,
            send,
        }),
    getEdits: (environmentId: number) =>
        ds.fetch<IRecordEdit[]>('/quality/edits/', {
            environment_id: environmentId,
        }),
    undo: (environmentId: number, editId: number, reason: string) =>
        ds.save<IRecordEdit>(`/quality/edit/${editId}/undo/`, {
            environment_id: environmentId,
            reason,
        }),
};
