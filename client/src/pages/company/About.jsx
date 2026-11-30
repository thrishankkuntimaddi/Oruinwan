import React from 'react';
import { Link } from 'react-router-dom';
import { Users, Sparkles, Globe, Shield, ArrowRight, Building2, Github, MapPin } from 'lucide-react';
import PublicPageShell from '../../components/layout/PublicPageShell';
import { PageHero, Block, Split, Grid, Card, CTABand } from '../../components/public/PublicKit';
import BRAND from '../../shared/brand';
import LEGAL from '../../shared/legal';
import { REPO_URL } from '../landing/data';

const VALUES = [
    { icon: Users, color: '#8ea6ff', title: 'People first', desc: 'Every decision starts with one question: does this make the people using it better at what they do?' },
    { icon: Sparkles, color: '#c8a274', title: 'AI with purpose', desc: 'AI should help people think, not replace them. Agents work alongside your team, only in the conversations you choose.' },
    { icon: Globe, color: '#5cc995', title: 'Open by default', desc: `${BRAND.name}’s code is public on GitHub under the MIT License. You can read how it works, or run it yourself.` },
    { icon: Shield, color: '#b59cff', title: 'Privacy as the baseline', desc: 'Messages are encrypted on your device, admins can’t read them, and there are no per-person activity reports. On every plan, including Free.' },
];

const FACTS = [
    { title: 'Who runs it', desc: `${BRAND.name} is built and run by ${LEGAL.operatorLine}.` },
    { title: 'Where', desc: `${LEGAL.address.slice(-2).join(', ')}. Servers in Mumbai, India.` },
    { title: 'How it’s funded', desc: 'By Pro subscriptions. No advertising, and we never sell data.' },
    { title: 'Where it runs', desc: 'On the web, Windows, macOS, Linux, Android and iPhone, from one codebase.' },
];

export default function About() {
    return (
        <PublicPageShell title="About">
            <PageHero
                crumb="About"
                eyebrow={`About ${BRAND.name}`}
                icon={Building2}
                title={<>One workspace for <span className="orw-gloss-text">a team’s conversations.</span></>}
                lead={`${BRAND.name} brings chat, huddles, tasks, notes and AI into one place, for teams that lose hours every week switching between tools.`}
            />

            <Block>
                <Split eyebrow="Why it exists" title="Good tools shouldn’t need a big budget.">
                    <p>How a team talks matters as much as what it works on. {BRAND.name} keeps the conversation, the decisions and the work in one place, so nothing gets lost between apps.</p>
                    <p>Most of it is free for good. Pro adds more room for teams that need it, at a price a small team can pay.</p>
                </Split>
            </Block>

            <Block eyebrow="What we hold to" title="Our values." slab>
                <Grid min={240}>
                    {VALUES.map(v => (
                        <Card key={v.title} icon={v.icon} color={v.color} title={v.title}><p>{v.desc}</p></Card>
                    ))}
                </Grid>
            </Block>

            <Block eyebrow="The company" title="Small, independent, and in India.">
                <Grid min={220}>
                    {FACTS.map(f => (
                        <Card key={f.title} title={f.title}><p>{f.desc}</p></Card>
                    ))}
                </Grid>
            </Block>

            <CTABand
                eyebrow="Get involved"
                title="Read the code, or say hello."
                lead={`Found a bug, have an idea, or want to contribute? ${BRAND.name} is built in the open.`}
                actions={
                    <>
                        <a href={REPO_URL} target="_blank" rel="noopener noreferrer" className="orw-btn orw-btn--primary orw-btn--lg">
                            <Github size={16} aria-hidden="true" /> View on GitHub
                        </a>
                        <Link to="/contact" className="orw-btn orw-btn--ghost orw-btn--lg">
                            <MapPin size={16} aria-hidden="true" /> Contact <ArrowRight size={16} aria-hidden="true" />
                        </Link>
                    </>
                }
            />
        </PublicPageShell>
    );
}
