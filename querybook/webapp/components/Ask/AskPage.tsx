import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useSelector } from 'react-redux';

import { getCertifiedAnswers, getFirstLine, IAskContext } from 'const/ask';
import { getClaudeLink } from 'const/certification';
import { useBrowserTitle } from 'hooks/useBrowserTitle';
import { copy } from 'lib/utils';
import { formatError } from 'lib/utils/error';
import { getQueryString, replaceQueryString } from 'lib/utils/query-string';
import { currentEnvironmentSelector } from 'redux/environment/selector';
import { HomeResource } from 'resource/home';
import { Button } from 'ui/Button/Button';
import { Link } from 'ui/Link/Link';
import { Loading } from 'ui/Loading/Loading';

import { AskBox } from './AskBox';

import 'components/EditMap/EditMap.scss';
import './Ask.scss';

const Found: React.FC<{ context: IAskContext; envName: string }> = ({
    context,
    envName,
}) => {
    const answers = getCertifiedAnswers(context);
    const { metrics, prompt } = context;

    const openClaude = () => {
        copy(prompt);
        window.open(getClaudeLink(prompt), '_blank', 'noopener');
        toast.success(
            "Copied the question. Paste it into Claude if it isn't there already."
        );
    };

    return (
        <>
            {answers.length > 0 && (
                <section className="Ask-section">
                    <h2>Already certified</h2>
                    <p className="EditMap-hint">
                        An admin has signed off on these. Open one to run it
                        from its notebook.
                    </p>
                    {answers.map(({ metric, measure }) => (
                        <Link
                            key={`${metric.id}-${measure.key}`}
                            to={`/${envName}/metric/${metric.id}/`}
                            className="Ask-answer"
                        >
                            <span className="DictionaryPill confirmed">
                                Certified
                            </span>
                            <span className="Ask-answer-name">
                                {metric.name} › {measure.label}
                            </span>
                            <span className="DictionaryFaint">
                                {getFirstLine(measure.definition)}
                            </span>
                        </Link>
                    ))}
                </section>
            )}
            <section className="Ask-section">
                <h2>
                    {metrics.length > 0
                        ? 'What the dictionary says'
                        : 'Nothing in the dictionary matches'}
                </h2>
                {metrics.length === 0 && (
                    <p className="EditMap-hint">
                        Try the words the dictionary uses, or ask Claude anyway.
                        It will be told that no definition matched.
                    </p>
                )}
                {metrics.map((metric) => (
                    <Link
                        key={metric.id}
                        to={`/${envName}/metric/${metric.id}/`}
                        className="Ask-answer"
                    >
                        <span className="Ask-answer-name">{metric.name}</span>
                        <span className="DictionaryFaint">
                            {getFirstLine(metric.definition) || metric.area}
                        </span>
                    </Link>
                ))}
            </section>
            <section className="Ask-section">
                <h2>Take it to Claude</h2>
                <p className="EditMap-hint">
                    Claude opens under your own account with your question and
                    the text below. It has definitions, table and column names
                    and certified SQL. It never has records or query results.
                </p>
                <div className="DictionaryForm-actions">
                    <Button
                        icon="ExternalLink"
                        title="Open in Claude"
                        color="confirm"
                        onClick={openClaude}
                    />
                    <Button
                        icon="Copy"
                        title="Copy"
                        onClick={() => {
                            copy(prompt);
                            toast.success('Copied.');
                        }}
                    />
                </div>
                <details className="Ask-details">
                    <summary>What Athena sends</summary>
                    <pre className="Ask-prompt">{prompt}</pre>
                </details>
            </section>
        </>
    );
};

// Type a question, see what the dictionary says about it, and take both to
// Claude. Athena never calls Claude itself.
export const AskPage: React.FC = () => {
    const environment = useSelector(currentEnvironmentSelector);
    const [question, setQuestion] = useState<string>(
        () => getQueryString().q ?? ''
    );
    // Counts each ask, so the same question can be asked again after an error
    const [asks, setAsks] = useState(0);
    const [context, setContext] = useState<IAskContext>(null);
    const [error, setError] = useState<unknown>(null);
    useBrowserTitle('Ask Claude');

    useEffect(() => {
        setContext(null);
        setError(null);
        if (!question) {
            return;
        }
        let gone = false;
        HomeResource.ask(environment.id, question).then(
            ({ data }) => !gone && setContext(data),
            (reason) => !gone && setError(reason)
        );
        return () => {
            gone = true;
        };
    }, [environment.id, question, asks]);

    const ask = (asked: string) => {
        replaceQueryString({ q: asked });
        setQuestion(asked);
        setAsks((n) => n + 1);
    };

    return (
        <div className="MetricPage single EditMap Ask">
            <div className="MetricPage-main">
                <div className="DictionaryCrumb">Dictionary</div>
                <div className="EditMap-title">
                    <h1>Ask Claude</h1>
                </div>
                <p className="EditMap-intro">
                    Type a question about the numbers. Athena finds the
                    definitions that match, shows any measure that is already
                    certified, and hands the rest to Claude.
                </p>
                <AskBox initial={question} onAsk={ask} autoFocus />
                {error ? (
                    <p className="EditMap-hint">{formatError(error)}</p>
                ) : question && !context ? (
                    <Loading />
                ) : (
                    context && (
                        <Found context={context} envName={environment.name} />
                    )
                )}
            </div>
        </div>
    );
};
