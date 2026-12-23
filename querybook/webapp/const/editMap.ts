export type EditStatus = 'live' | 'approved' | 'proposed' | 'locked';
export type EditMapKind = 'team' | 'field' | 'rule';
export type EditRuleKind =
    | 'required'
    | 'allowed'
    | 'also'
    | 'history'
    | 'lock'
    | 'check'
    | 'who'
    | 'general'
    | 'app_only';

export interface IEditTeam {
    id: number;
    name: string;
    description: string | null;
    // Where the members come from when the list isn't kept here
    members_source: string | null;
    // The emails or usernames of the people on it
    members: string[];
    // Everyone in the environment is on it
    everyone: boolean;
}

export interface IEditField {
    id: number;
    table_name: string;
    column_name: string;
    status: EditStatus;
    // Which rows a team may edit, in words
    reach: string | null;
    note: string | null;
    team_ids: number[];
}

export interface IEditRule {
    id: number;
    // No table: the rule is about every edit
    table_name: string | null;
    // Separated by commas. "*" is the whole table
    column_names: string | null;
    kind: EditRuleKind;
    title: string | null;
    rule: string;
    source: string | null;
    allowed_values: string[] | null;
    // The new values that need a reason. An empty list: every change does
    reason_values: string[] | null;
}

export interface IEditMap {
    teams: IEditTeam[];
    fields: IEditField[];
    rules: IEditRule[];
}

export interface IEditCheck {
    allowed: boolean;
    problems: string[];
    linked_changes: string[];
}

export type EditMapEntry = IEditTeam | IEditField | IEditRule;
export type EditMapValues = Record<string, string | string[] | number[] | null>;

export const EDIT_STATUS_LABELS: Record<EditStatus, string> = {
    live: 'Live',
    approved: 'Approved',
    proposed: 'Proposed',
    locked: 'Locked',
};

export const EDIT_STATUS_HELP: Record<EditStatus, string> = {
    live: 'Already editable through a tool',
    approved: 'Cleared for editing',
    proposed: 'Waiting for an admin to approve it',
    locked: 'Never edited outside its app',
};

// The dictionary's pill colors, reused
export const EDIT_STATUS_COLOR: Record<EditStatus, string> = {
    live: 'confirmed',
    approved: 'needs_review',
    proposed: 'draft',
    locked: 'blocked',
};

export const RULE_KIND_LABELS: Record<EditRuleKind, string> = {
    required: 'Required',
    allowed: 'Allowed values',
    also: 'Also changes',
    history: 'History',
    lock: 'Lock',
    check: 'Check',
    who: 'Who',
    general: 'For every edit',
    app_only: 'Leave in the app',
};
