/** Minimal 20x20 line icons matching the DSH visual language (inherit currentColor). */
const wrap = (inner: string): string =>
  `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

export const ICON = {
  sparkle: wrap('<path d="M10 2.8l1.55 4.15L15.7 8.5l-4.15 1.55L10 14.2l-1.55-4.15L4.3 8.5l4.15-1.55L10 2.8z"/><path d="M15.6 13.4l.55 1.45 1.45.55-1.45.55-.55 1.45-.55-1.45-1.45-.55 1.45-.55.55-1.45z"/>'),
  plus: wrap('<path d="M10 4.5v11M4.5 10h11"/>'),
  settings: wrap('<path d="M4 6h7M15 6h1M4 14h1M9 14h7"/><circle cx="13" cy="6" r="1.7"/><circle cx="7" cy="14" r="1.7"/>'),
  sessions: wrap('<path d="M5 4h11M5 9h11M5 14h7"/><path d="M2 4h.1M2 9h.1M2 14h.1"/>'),
  dock: wrap('<rect x="3" y="4" width="14" height="12" rx="2"/><path d="M12.5 4v12"/>'),
  float: wrap('<rect x="3" y="6" width="10" height="9" rx="1.8"/><path d="M6.5 3.8h7.7A2 2 0 0 1 16.2 5.8v7.4"/>'),
  close: wrap('<path d="M5 5l10 10M15 5L5 15"/>'),
  image: wrap('<rect x="3" y="4" width="14" height="12" rx="2"/><circle cx="7.4" cy="8.3" r="1.3"/><path d="M4.2 15l3.7-3.8 2.8 2.8 2-2 3.1 3.1"/>'),
  camera: wrap('<path d="M3 7.2A1.7 1.7 0 0 1 4.7 5.5h1.5l1.1-1.6h5.4l1.1 1.6h1.5A1.7 1.7 0 0 1 17 7.2v7.3a1.7 1.7 0 0 1-1.7 1.7H4.7A1.7 1.7 0 0 1 3 14.5V7.2z"/><circle cx="10" cy="10.9" r="3"/>'),
  send: wrap('<path d="M10 15.2V5"/><path d="M5.5 9.5L10 5l4.5 4.5"/>'),
  stop: '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><rect x="5.2" y="5.2" width="9.6" height="9.6" rx="2" fill="currentColor"/></svg>',
  tool: wrap('<path d="M4.2 5.2l4.2 4.8-4.2 4.8"/><path d="M10 14.8h5.8"/>'),
  toolReturn: wrap('<path d="M7.2 5.2L3.5 8.8l3.7 3.6"/><path d="M3.7 8.8h8.2a4.2 4.2 0 0 1 4.2 4.2v1.6"/>'),
  chevron: wrap('<path d="M7.6 4.8l5.2 5.2-5.2 5.2"/>'),
  chevronDown: wrap('<path d="M4.8 7.6l5.2 5.2 5.2-5.2"/>'),
  copy: wrap('<rect x="7" y="7" width="9" height="10" rx="2"/><path d="M13 7V5.8A1.8 1.8 0 0 0 11.2 4H5.8A1.8 1.8 0 0 0 4 5.8v7.4A1.8 1.8 0 0 0 5.8 15H7"/>'),
  check: wrap('<path d="M4.5 10.4l3.6 3.6 7.4-8"/>'),
  alert: wrap('<path d="M10 3.4l7.4 13H2.6L10 3.4z"/><path d="M10 8v3.5"/><circle cx="10" cy="14.1" r=".55" fill="currentColor" stroke="none"/>'),
  rollback: wrap('<path d="M4.2 5.5v4h4"/><path d="M4.8 9.4A6.2 6.2 0 1 1 6.2 14.5"/>'),
  xSmall: wrap('<path d="M6 6l8 8M14 6l-8 8"/>'),
};

export type AgentIconName = keyof typeof ICON;
