// Section library: every section type a builder resume can contain.
//
// kind decides how a section is edited and rendered:
//   text     – one free-text paragraph
//   entries  – repeatable entries (title, subtitle, date, location, link, bullets)
//   keyvalue – rows of "label: value" (skills, languages)
//   list     – a plain list of short items (interests, courses)

export const uid = () => Math.random().toString(36).slice(2, 10);

const entryFields = (title, subtitle, opts = {}) => ({
  title,
  subtitle,
  date: opts.date ?? 'Dates',
  location: opts.location === false ? null : (opts.location ?? 'Location'),
  link: opts.link ? 'Link (URL)' : null,
  bullets: opts.bullets !== false,
});

export const SECTION_TYPES = {
  summary: {
    label: 'Summary', kind: 'text', icon: '¶',
    description: 'A short professional profile',
    keywords: 'profile about objective overview introduction',
  },
  experience: {
    label: 'Experience', kind: 'entries', icon: '◆',
    description: 'Jobs, internships and roles',
    keywords: 'work employment jobs career internship professional',
    fields: entryFields('Role', 'Company'),
  },
  education: {
    label: 'Education', kind: 'entries', icon: '▲',
    description: 'Degrees, schools and coursework',
    keywords: 'school university college degree academic',
    fields: entryFields('Institution', 'Degree'),
  },
  projects: {
    label: 'Projects', kind: 'entries', icon: '■',
    description: 'Things you built, with links',
    keywords: 'portfolio side work github case study',
    fields: entryFields('Project', 'Tech stack / role', { location: false, link: true }),
  },
  skills: {
    label: 'Skills', kind: 'keyvalue', icon: '✦',
    description: 'Grouped skills and tools',
    keywords: 'technical tools technologies competencies stack',
    labels: { label: 'Group', value: 'Skills' },
  },
  certifications: {
    label: 'Certifications', kind: 'entries', icon: '✔',
    description: 'Licences and certificates',
    keywords: 'certificate licence license credential',
    fields: entryFields('Certification', 'Issuer', { location: false, link: true, bullets: false }),
  },
  awards: {
    label: 'Awards', kind: 'entries', icon: '★',
    description: 'Honours, prizes and scholarships',
    keywords: 'honors honours achievements prizes scholarships',
    fields: entryFields('Award', 'Awarded by', { location: false }),
  },
  publications: {
    label: 'Publications', kind: 'entries', icon: '✎',
    description: 'Papers, articles and talks',
    keywords: 'papers research articles talks conference journal',
    fields: entryFields('Title', 'Venue / co-authors', { location: false, link: true }),
  },
  volunteering: {
    label: 'Volunteering', kind: 'entries', icon: '♥',
    description: 'Volunteer and community work',
    keywords: 'volunteer community nonprofit charity',
    fields: entryFields('Role', 'Organisation'),
  },
  leadership: {
    label: 'Leadership & Activities', kind: 'entries', icon: '⚑',
    description: 'Clubs, societies and leadership roles',
    keywords: 'activities extracurricular clubs societies leadership',
    fields: entryFields('Role', 'Organisation'),
  },
  languages: {
    label: 'Languages', kind: 'keyvalue', icon: '✱',
    description: 'Spoken languages and fluency',
    keywords: 'spoken fluency proficiency',
    labels: { label: 'Language', value: 'Proficiency' },
  },
  courses: {
    label: 'Courses', kind: 'list', icon: '≡',
    description: 'Relevant coursework or training',
    keywords: 'coursework training classes learning',
  },
  interests: {
    label: 'Interests', kind: 'list', icon: '☺',
    description: 'Hobbies and interests',
    keywords: 'hobbies personal',
  },
  references: {
    label: 'References', kind: 'entries', icon: '☏',
    description: 'People who can vouch for you',
    keywords: 'referees contacts recommendation',
    fields: entryFields('Name', 'Position, company', { date: 'Email / phone', location: false, bullets: false }),
  },
  custom: {
    label: 'Custom section', kind: 'entries', icon: '+',
    description: 'Any other section, your own title',
    keywords: 'other blank generic new',
    fields: entryFields('Title', 'Subtitle', { link: true }),
  },
};

// A bullet is a plain string, or { text, link } once it links somewhere.
export const bulletText = (b) => (b && typeof b === 'object' ? b.text ?? '' : b ?? '');
export const bulletLink = (b) => (b && typeof b === 'object' ? b.link ?? null : null);

// Entries and key–value rows can sit on one line or on two. An item without
// its own `layout` follows the template. An entry's `link` links its title and
// `subLink` its subtitle; other items keep a `link` for their whole text.
export const LAYOUTS = { one: 'One line', two: 'Two lines' };

export function newItem(type) {
  const t = SECTION_TYPES[type];
  if (t.kind === 'entries') return { id: uid(), title: '', subtitle: '', date: '', location: '', link: '', bullets: [] };
  if (t.kind === 'keyvalue') return { id: uid(), label: '', value: '' };
  if (t.kind === 'list') return { id: uid(), text: '' };
  return null;
}

export function newSection(type) {
  const t = SECTION_TYPES[type];
  const s = { id: uid(), type, title: t.label, hidden: false, collapsed: false };
  if (t.kind === 'text') s.text = '';
  else s.items = [newItem(type)];
  if (t.kind === 'list') s.inline = type === 'interests';
  return s;
}

export const CONTACT_TYPES = {
  email: { label: 'Email', placeholder: 'you@example.com' },
  phone: { label: 'Phone', placeholder: '+1 555 010 2030' },
  location: { label: 'Location', placeholder: 'City, Country' },
  website: { label: 'Website', placeholder: 'yourname.dev' },
  linkedin: { label: 'LinkedIn', placeholder: 'linkedin.com/in/yourname' },
  github: { label: 'GitHub', placeholder: 'github.com/yourname' },
  other: { label: 'Other', placeholder: 'Anything else' },
};

const e = (title, subtitle, date, location, bullets, link = '') =>
  ({ id: uid(), title, subtitle, date, location, link, bullets });

// Fictional sample content used for "New from sample" and template thumbnails.
export function sampleDoc() {
  return {
    header: {
      name: 'Alex Morgan',
      headline: 'Product Designer · Design Systems & Accessibility',
      contacts: [
        { id: uid(), type: 'email', value: 'alex.morgan@example.com' },
        { id: uid(), type: 'phone', value: '+1 555 010 2030' },
        { id: uid(), type: 'location', value: 'Berlin, Germany' },
        { id: uid(), type: 'linkedin', value: 'linkedin.com/in/alexmorgan' },
        { id: uid(), type: 'website', value: 'alexmorgan.design' },
      ],
    },
    sections: [
      { id: uid(), type: 'summary', title: 'Summary', hidden: false, collapsed: false,
        text: 'Product designer with 7 years of experience shipping data-heavy B2B tools. I turn messy workflows into calm, accessible interfaces and build the design systems that keep them consistent.' },
      { id: uid(), type: 'experience', title: 'Experience', hidden: false, collapsed: false, items: [
        e('Senior Product Designer', 'Northwind Analytics', 'Mar 2022 – Present', 'Berlin, DE', [
          'Led the redesign of the reporting suite used by **40k** analysts; cut time-to-first-report by 35%.',
          'Built and documented a token-based design system adopted by 6 product teams.',
          'Ran WCAG 2.2 audits and fixed 120+ issues with engineering, reaching AA conformance.',
        ]),
        e('Product Designer', 'Bluefin Logistics', 'Jun 2019 – Feb 2022', 'Remote', [
          'Designed the supplier onboarding flow end to end, raising completion from 58% to 81%.',
          'Introduced fortnightly usability testing with customers and support staff.',
        ]),
      ] },
      { id: uid(), type: 'projects', title: 'Projects', hidden: false, collapsed: false, items: [
        e('Contrast Lab', 'Figma plugin · TypeScript', '2023', '', [
          'Open-source plugin that checks colour contrast across whole files; 12k installs.',
        ], 'https://example.com/contrast-lab'),
      ] },
      { id: uid(), type: 'education', title: 'Education', hidden: false, collapsed: false, items: [
        e('University of the Arts', 'B.A. Interaction Design', '2015 – 2019', 'Berlin, DE', [
          'Thesis: *Designing for low-vision users in dense dashboards*.',
        ]),
      ] },
      { id: uid(), type: 'skills', title: 'Skills', hidden: false, collapsed: false, items: [
        { id: uid(), label: 'Design', value: 'Figma, prototyping, design systems, usability testing' },
        { id: uid(), label: 'Accessibility', value: 'WCAG 2.2, screen readers, inclusive research' },
        { id: uid(), label: 'Code', value: 'HTML, CSS, TypeScript, React (basic)' },
      ] },
      { id: uid(), type: 'languages', title: 'Languages', hidden: false, collapsed: false, items: [
        { id: uid(), label: 'English', value: 'Native' },
        { id: uid(), label: 'German', value: 'Professional (C1)' },
      ] },
    ],
  };
}

export function blankDoc() {
  return {
    header: {
      name: '',
      headline: '',
      contacts: [
        { id: uid(), type: 'email', value: '' },
        { id: uid(), type: 'phone', value: '' },
        { id: uid(), type: 'location', value: '' },
      ],
    },
    sections: [newSection('summary'), newSection('experience'), newSection('education'), newSection('skills')],
  };
}
