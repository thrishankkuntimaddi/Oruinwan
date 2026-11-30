import React from 'react';
import { Briefcase, ArrowRight, Github, Mail, GitPullRequest, Bug, Languages } from 'lucide-react';
import PublicPageShell from '../components/layout/PublicPageShell';
import { PageHero, Block, Grid, Card, Callout } from '../components/public/PublicKit';
import BRAND from '../shared/brand';
import LEGAL from '../shared/legal';
import { REPO_URL } from './landing/data';

// There are no open roles. When there are, list them here with their real terms
// (type, location, pay) — never placeholder roles.

const WAYS = [
    { icon: GitPullRequest, color: '#8ea6ff', title: 'Contribute code', desc: `${BRAND.name} is open source under the MIT License. Pick an issue on GitHub or propose a change; CONTRIBUTING.md explains how.` },
    { icon: Bug, color: '#c8a274', title: 'Report bugs', desc: 'Something broke or felt wrong? Open an issue with the steps to reproduce it. Security problems go to email instead.' },
    { icon: Languages, color: '#5cc995', title: 'Share ideas', desc: 'Tell us what your team needs. Many features started as one message from someone using the product.' },
];

export default function Careers() {
    return (
        <PublicPageShell title="Careers">
            <PageHero
                crumb="Careers"
                eyebrow="Careers"
                icon={Briefcase}
                title={<>No open roles <span className="orw-gloss-text">right now.</span></>}
                lead={`${BRAND.name} is built by a very small team at ${LEGAL.operator}. We aren’t hiring at the moment, but you can still help build it.`}
                actions={
                    <a href={REPO_URL} target="_blank" rel="noopener noreferrer" className="orw-btn orw-btn--primary orw-btn--lg">
                        <Github size={16} aria-hidden="true" /> Contribute on GitHub
                    </a>
                }
            />

            <Block eyebrow="Get involved" title="Ways to help today." slab>
                <Grid min={240}>
                    {WAYS.map(w => (
                        <Card key={w.title} icon={w.icon} color={w.color} title={w.title}><p>{w.desc}</p></Card>
                    ))}
                </Grid>
            </Block>

            <Block eyebrow="Later" title="When we hire.">
                <div data-reveal style={{ maxWidth: 760 }}>
                    <Callout>
                        Open roles will be listed on this page with their real terms: the work, where it’s based, and the pay. We never ask applicants for money.
                    </Callout>
                    <p className="orw-lead" style={{ fontSize: 15 }}>
                        Want us to keep you in mind? Email <a href={`mailto:${LEGAL.email}?subject=${encodeURIComponent(`${BRAND.name}: future roles`)}`} className="orw-link" style={{ fontSize: 'inherit' }}>{LEGAL.email}</a>{' '}
                        with a short note and a link to your work.
                    </p>
                    <a href={`mailto:${LEGAL.email}`} className="orw-btn orw-btn--ghost">
                        <Mail size={14} aria-hidden="true" /> Write to us <ArrowRight size={14} aria-hidden="true" />
                    </a>
                </div>
            </Block>
        </PublicPageShell>
    );
}
