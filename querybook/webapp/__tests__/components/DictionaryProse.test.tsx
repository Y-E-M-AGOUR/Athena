import { mount } from 'enzyme';
import React from 'react';

import { Prose } from 'components/Dictionary/Prose';

describe('Prose', () => {
    it('splits paragraphs and renders bold and code as elements', () => {
        const wrapper = mount(<Prose text={'One **two** `three`\n\n\nFour'} />);

        expect(wrapper.find('p').map((p) => p.text())).toEqual([
            'One two three',
            'Four',
        ]);
        expect(wrapper.find('strong').text()).toBe('two');
        expect(wrapper.find('code').text()).toBe('three');
    });

    it('never renders text as HTML', () => {
        const wrapper = mount(<Prose text="<img src=x onerror=alert(1)>" />);

        expect(wrapper.find('img')).toHaveLength(0);
        expect(wrapper.text()).toBe('<img src=x onerror=alert(1)>');
    });
});
