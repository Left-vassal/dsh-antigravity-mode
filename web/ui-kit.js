// ============================================================================
// Antigravity Unified UI Kit (DADS Tier-3 Shared Primitives)
// - Single source of truth for DOM creation, Badges, Buttons, Info Hints & SVG
// - Strict security invariant: ZERO HTML string parsing; pure DOM APIs only.
// ============================================================================

export const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Shared DOM element factory used across all frontend modules.
 */
export function domEl(tag, className = '', text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

/**
 * Shared SVG element factory used across all frontend modules.
 */
export function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  return node;
}

/**
 * Canonical borderless capsule badge (matches the Swarm badge aesthetic).
 * @param {string} text
 * @param {{ tone?: 'neutral'|'info'|'success'|'warn'|'danger', className?: string, title?: string, leadNode?: Node }} [opts]
 */
export function uiBadge(text, opts = {}) {
  const tone = opts.tone || 'neutral';
  const classes = ['ui-badge', `is-${tone}`];
  if (opts.className) classes.push(opts.className);
  const badge = domEl('span', classes.join(' '));
  if (opts.title) badge.title = opts.title;
  if (opts.leadNode) badge.append(opts.leadNode);
  if (text !== undefined && text !== null && text !== '') {
    badge.append(opts.leadNode ? domEl('span', '', String(text)) : document.createTextNode(String(text)));
  }
  return badge;
}

/**
 * Canonical pill / action button factory.
 * @param {string} label
 * @param {{ variant?: 'default'|'primary'|'danger'|'ghost', className?: string, title?: string, iconNode?: Node, onClick?: Function, type?: string, disabled?: boolean }} [opts]
 */
export function uiButton(label, opts = {}) {
  const variant = opts.variant || 'default';
  const classes = ['pill-btn'];
  if (variant === 'primary') classes.push('is-primary');
  else if (variant === 'danger') classes.push('is-danger');
  else if (variant === 'ghost') classes.push('is-ghost');
  if (opts.className) classes.push(opts.className);
  const btn = document.createElement('button');
  btn.type = opts.type || 'button';
  btn.className = classes.join(' ');
  if (opts.title) btn.title = opts.title;
  if (opts.disabled) btn.disabled = true;
  if (opts.iconNode) btn.append(opts.iconNode);
  if (label !== undefined && label !== null && label !== '') {
    btn.append(document.createTextNode(String(label)));
  }
  if (typeof opts.onClick === 'function') {
    btn.onclick = opts.onClick;
  }
  return btn;
}

/**
 * Canonical restrained info-icon + hover Liquid Glass detail popover.
 */
export function uiInfoHint(detailText) {
  const txt = String(detailText || '').trim();
  if (!txt) return null;
  const wrap = domEl('span', 'ag-info-hint');
  wrap.tabIndex = 0;
  wrap.setAttribute('role', 'note');
  wrap.setAttribute('aria-label', txt);
  const svg = svgEl('svg', {
    viewBox: '0 0 16 16',
    width: '13',
    height: '13',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.4',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true'
  });
  svg.append(
    svgEl('circle', { cx: '8', cy: '8', r: '6' }),
    svgEl('path', { d: 'M8 7.2v3.6M8 5.2h.01' })
  );
  const pop = domEl('span', 'ag-info-popover', txt);
  wrap.append(svg, pop);
  return wrap;
}
