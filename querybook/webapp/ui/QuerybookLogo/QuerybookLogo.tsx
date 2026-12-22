import React from 'react';
import styled from 'styled-components';

import { getAppName } from 'lib/utils/global';

const StyledQuerybookLogo = styled.span`
    display: inline-flex;
    align-items: center;
    justify-content: center;

    font-size: ${({ size }) => `${size}rem`};
    .querybook-brandmark {
        width: ${({ size }) => `${size * 1.3}rem`};
        height: ${({ size }) => `${size * 1.3}rem`};
    }

    .querybook-wordmark {
        font-weight: 700;

        letter-spacing: -0.05em;
        padding-right: 0.05em;

        user-select: none;
        color: var(--color-accent-dark);
    }
`;

export const QuerybookLogo: React.FC<{
    size?: number;
    withBrandMark?: boolean;
    // Shown instead of the brand mark, see useDesignLogo
    designLogo?: string;
}> = ({ size = 2, withBrandMark, designLogo }) => (
    <StyledQuerybookLogo size={size}>
        {designLogo ? (
            <img
                src={designLogo}
                alt=""
                style={{ height: `${size * 1.3}rem`, marginRight: '0.4em' }}
            />
        ) : (
            withBrandMark && (
                <img
                    className="querybook-brandmark"
                    src={'/static/favicon/athena.svg'}
                    style={{ marginRight: '0.4em' }}
                />
            )
        )}
        <span className="querybook-wordmark">{getAppName()}</span>
    </StyledQuerybookLogo>
);
