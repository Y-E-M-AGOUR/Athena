import { IAskContext, IHomeSummary } from 'const/ask';
import ds from 'lib/datasource';

export const HomeResource = {
    get: (environmentId: number) =>
        ds.fetch<IHomeSummary>('/home/', { environment_id: environmentId }),
    ask: (environmentId: number, question: string) =>
        ds.fetch<IAskContext>('/ask/', {
            environment_id: environmentId,
            question,
        }),
};
