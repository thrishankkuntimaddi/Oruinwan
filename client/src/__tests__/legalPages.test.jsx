// @vitest-environment jsdom
// The public legal and company pages name the real operator (Razorpay checks them against the
// KYC) and carry no placeholder company, law or made-up content.
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../components/layout/PublicPageShell', () => ({ default: ({ children }) => <main>{children}</main> }));

import LEGAL from '../shared/legal';
import BRAND from '../shared/brand';
import Terms from '../pages/legal/Terms';
import Privacy from '../pages/legal/Privacy';
import Refunds from '../pages/legal/Refunds';
import CookieSettings from '../pages/legal/CookieSettings';
import Contact from '../pages/company/Contact';
import About from '../pages/company/About';
import Careers from '../pages/Careers';
import Blog from '../pages/company/Blog';
import Brand from '../pages/company/Brand';

afterEach(cleanup);

const text = (Page) => render(<MemoryRouter><Page /></MemoryRouter>).container.textContent;
const PLACEHOLDERS = /Gotluru|515672|Oruinwan Inc|Delaware|@oruinwan\.com|Data Protection Office|Monolith Gloss|Senior Full-Stack|Leadership Team/;

describe('legal pages', () => {
    it('one place holds the operator', () => {
        expect(LEGAL.operatorLine).toBe('Poelys, a sole proprietorship of Thrishank Kuntimaddi');
        expect(LEGAL.addressLine).toBe('Remote location');
        expect(BRAND.company).toBe(LEGAL.operator);
    });

    it.each([['Terms', Terms], ['Privacy', Privacy], ['Refunds', Refunds]])('%s names the operator, location and date', (_, Page) => {
        const t = text(Page);
        expect(t).toContain(LEGAL.operatorLine);
        expect(t).toContain(LEGAL.addressLine);
        for (const e of LEGAL.emails) expect(t).toContain(e);
        expect(t).toContain(LEGAL.updated);
        expect(t).not.toMatch(PLACEHOLDERS);
    });

    it('Terms and Privacy name Indian law and a Grievance Officer', () => {
        const terms = text(Terms);
        expect(terms).toContain(LEGAL.courts);
        expect(terms).toContain('Grievance Officer');
        expect(text(Privacy)).toContain('Digital Personal Data Protection Act, 2023');
    });

    it.each([['Contact', Contact], ['About', About], ['Careers', Careers], ['Blog', Blog], ['Brand', Brand], ['Cookies', CookieSettings]])(
        '%s has no placeholder company or made-up content', (_, Page) => {
            expect(text(Page)).not.toMatch(PLACEHOLDERS);
        },
    );

    it('Contact shows the business location', () => {
        const t = text(Contact);
        expect(t).toContain(LEGAL.operatorLine);
        for (const line of LEGAL.address) expect(t).toContain(line);
    });
});
