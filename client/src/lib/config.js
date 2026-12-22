export const DEFAULT_EVENT_INFO = {
  name: 'MIC STORM 2027',
  mainTagline: 'CREATE WITHOUT LIMITS',
  secondaryTagline: 'THINK • BUILD • TRANSFORM',
  college: 'MIC College of Technology',
  partner: 'DEVNOVATE',
  venue: 'MIC College of Technology, Kanchikacherla, NTR District, Andhra Pradesh – 521180',
  venueMapUrl: 'https://maps.app.goo.gl/hbd56yYG1p7coHQE9',
  registrationDeadlineIso: '2027-01-20T23:59:59+05:30',
  registrationDeadlineLabel: 'January 20, 2027',
  eventDateLabel: 'Announcing Soon',
  eventTiming: '9:00 AM – 4:00 PM',
  durationHours: 6,
  maxTeamSize: 2,
  feePerPerson: 200,
  outsidersAllowed: true,
  domains: ['AI / ML', 'Cybersecurity', 'Blockchain', 'Emerging Technologies'],
  coordinators: [
    { name: 'B. Mahesh', phone: '8341457479' },
    { name: 'B. Pavan', phone: '9347805071' },
  ],
  registrationsOpen: true,
};

export const DOMAIN_DETAILS = [
  {
    id: 'AI / ML',
    title: 'AI / ML',
    short: 'Artificial Intelligence & Machine Learning',
    description:
      'Build intelligent models, autonomous agents, computer vision systems, NLP copilots, and data-driven solutions that solve real-world problems.',
    accent: 'from-electric-400 to-cyan-300',
    glow: 'border-electric-400/35 hover:border-electric-300',
    tags: ['GenAI', 'Computer Vision', 'NLP', 'Predictive ML'],
  },
  {
    id: 'Cybersecurity',
    title: 'Cybersecurity',
    short: 'Defense, Privacy & Threat Intelligence',
    description:
      'Architect resilient security tools, intrusion detection engines, privacy-preserving systems, vulnerability analyzers, and zero-trust defenses.',
    accent: 'from-storm-orange to-storm-yellow',
    glow: 'border-storm-orange/35 hover:border-storm-yellow',
    tags: ['AppSec', 'Threat Detection', 'Zero Trust', 'Forensics'],
  },
  {
    id: 'Blockchain',
    title: 'Blockchain',
    short: 'Web3, Smart Contracts & Digital Trust',
    description:
      'Engineer transparent decentralized applications, verifiable credential systems, tamper-proof supply chains, and next-gen smart contracts.',
    accent: 'from-sky-400 to-indigo-400',
    glow: 'border-sky-400/35 hover:border-indigo-300',
    tags: ['Smart Contracts', 'DePIN', 'Credentials', 'Web3'],
  },
  {
    id: 'Emerging Technologies',
    title: 'Emerging Technologies',
    short: 'IoT, AR/VR, Edge & Next-Gen Systems',
    description:
      'Push boundaries with connected IoT hardware, spatial computing, sustainability tech, edge automation, and high-impact open innovation.',
    accent: 'from-storm-amber to-electric-400',
    glow: 'border-storm-amber/35 hover:border-electric-400',
    tags: ['IoT', 'AR / VR', 'Edge Tech', 'GreenTech'],
  },
];
