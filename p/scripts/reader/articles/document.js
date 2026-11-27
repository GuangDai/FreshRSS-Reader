function escapeHtml(value) {
	return String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export function safeLink(value) {
	try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) ? url.href : null; } catch { return null; }
}

/** Accept computed colours, never declarations or unresolved CSS variables. */
function safeColour(value, fallback) {
	if (typeof value !== 'string') return fallback;
	const colour = value.trim();
	const valid = /^(?:#[a-f\d]{3,4}|#[a-f\d]{6}(?:[a-f\d]{2})?|Canvas|CanvasText|LinkText|ButtonText|transparent)$/i.test(colour) ||
		/^(?:rgba?|hsla?|oklab|oklch|lab|lch)\([+\-\d.eE% ,/]+\)$/.test(colour) ||
		/^color\((?:srgb|srgb-linear|display-p3|a98-rgb|prophoto-rgb|rec2020|xyz|xyz-d50|xyz-d65) [+\-\d.eE% /]+\)$/.test(colour);
	return valid && (!globalThis.CSS?.supports || CSS.supports('color', colour)) ? colour : fallback;
}

function articleTheme(theme, preferences) {
	const dark = typeof theme === 'boolean' ? theme : theme?.dark === true;
	const fallback = {
		dark,
		surface: dark ? '#171d1a' : typeof theme === 'boolean' && preferences.style === 'paper' ? '#fbf6eb' : '#fff',
		text: dark ? '#e5eee8' : '#25342b',
		muted: dark ? '#acbdb1' : '#66756c',
		accent: dark ? '#a6d7b5' : '#236240',
		subtle: dark ? '#242e28' : '#f2f5ef',
		line: dark ? '#35493d' : '#799980',
		radius: '6px',
	};
	if (!theme || typeof theme !== 'object') return fallback;
	for (const key of ['surface', 'text', 'muted', 'accent', 'subtle', 'line']) fallback[key] = safeColour(theme[key], fallback[key]);
	if (typeof theme.radius === 'string' && /^(?:0|(?:\d+(?:\.\d+)?|\.\d+)(?:px|rem|em))$/.test(theme.radius.trim())) {
		fallback.radius = theme.radius.trim();
	}
	return fallback;
}

/** Runs only as our nonce-authorised script inside the opaque article frame. */
function articleInteractions(channel, parentOrigin) {
	const send = (action, key) => parent.postMessage({ type: 'reader-article', channel, action, key }, parentOrigin);
	const scroll = direction => window.scrollBy({
		top: direction * innerHeight * 0.9,
		behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
	});
	document.addEventListener('keydown', event => {
		if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey ||
			event.target.closest('input,select,textarea,[contenteditable]:not([contenteditable="false"])')) return;
		const key = event.key.toLowerCase();
		if (key === ' ' && !event.target.closest('button,[role="button"]')) {
			event.preventDefault(); scroll(event.shiftKey ? -1 : 1); return;
		}
		if (!['j', 'k', 'n', 'p', 'm', 's', 'v', 'o', 'l', 'r', '/', '?', 'escape'].includes(key)) return;
		event.preventDefault(); send('key', key);
	});
	window.addEventListener('message', event => {
		if (event.source !== parent || event.origin !== parentOrigin || event.data?.type !== 'reader-scroll' ||
			event.data.channel !== channel || ![1, -1].includes(event.data.direction)) return;
		scroll(event.data.direction);
	});
	for (const type of ['click', 'auxclick']) {
		document.addEventListener(type, event => {
			if (event.button <= 1 && event.target.closest('#article-title-link')) send('original');
		});
	}
	document.addEventListener('click', event => {
		const tag = event.target.closest('[data-tag]');
		if (tag) { event.preventDefault(); send('tag', tag.dataset.tag); }
	});
}

/** Untrusted content remains in an opaque frame; CSP permits only our input bridge. */
export function articleDocument(article, preferences, theme, allowImages = false, labels = {}, interactions = null) {
	const palette = articleTheme(theme, preferences);
	const font = preferences.style === 'paper' ? 'ui-serif,"Noto Serif CJK SC",Georgia,serif' : 'system-ui,-apple-system,sans-serif';
	const template = document.createElement('template');
	template.innerHTML = article.content;
	const content = template.content;
	content.querySelectorAll('iframe').forEach(node => {
		const href = safeLink(node.getAttribute('src') || node.querySelector('source')?.getAttribute('src'));
		if (href) {
			const link = document.createElement('a');
			link.href = href;
			link.textContent = labels.media || 'Open embedded media';
			node.replaceWith(link);
		} else node.remove();
	});
	const safeMediaSources = new Set();
	content.querySelectorAll('video,audio').forEach(node => {
		const direct = safeLink(node.getAttribute('src'));
		const sources = [...node.querySelectorAll('source')].map(source => ({
			href: safeLink(source.getAttribute('src')),
			type: source.getAttribute('type') || '',
		})).filter(item => Boolean(item.href));
		const primary = direct || sources[0]?.href;
		if (!primary) { node.remove(); return; }
		if (!allowImages) {
			const link = document.createElement('a');
			link.href = primary;
			link.textContent = labels.media || 'Open embedded media';
			node.replaceWith(link);
			return;
		}
		for (const attr of [...node.attributes]) node.removeAttribute(attr.name);
		node.setAttribute('controls', '');
		node.setAttribute('preload', 'metadata');
		node.setAttribute('referrerpolicy', 'no-referrer');
		if (direct) node.setAttribute('src', direct);
		node.replaceChildren();
		for (const item of sources) {
			const source = document.createElement('source');
			source.setAttribute('src', item.href);
			if (/^[a-z0-9.+/-]{3,64}(?:;\s*codecs=[^;]+)?$/i.test(item.type.trim())) {
				source.setAttribute('type', item.type.trim());
			}
			safeMediaSources.add(source);
			node.append(source);
		}
	});
	content.querySelectorAll('script,style,link,meta,base,object,embed,form,input,button,textarea,select').forEach(node => node.remove());
	content.querySelectorAll('source').forEach(node => { if (!safeMediaSources.has(node)) node.remove(); });
	const removedAttributes = ['style', 'color', 'bgcolor', 'text', 'link', 'vlink', 'alink', 'face', 'srcdoc',
		'id', 'name', 'srcset', 'poster', 'background', 'nonce'];
	content.querySelectorAll('*').forEach(node => {
		for (const attribute of [...node.attributes]) {
			if (attribute.name.startsWith('on') || removedAttributes.includes(attribute.name)) {
				node.removeAttribute(attribute.name);
			}
		}
	});
	content.querySelectorAll('a').forEach(link => {
		const href = safeLink(link.getAttribute('href'));
		if (href) { link.href = href; link.target = '_blank'; link.rel = 'noopener noreferrer'; } else link.removeAttribute('href');
	});
	let imagesHiddenByPrivacy = false;
	content.querySelectorAll('img').forEach(img => {
		if (!allowImages || !safeLink(img.getAttribute('src'))) {
			if (!allowImages) imagesHiddenByPrivacy = true;
			const caption = document.createElement('span'); caption.className = 'meta';
			caption.textContent = img.getAttribute('alt') || labels.image || 'Image blocked';
			img.replaceWith(caption); return;
		}
		img.loading = 'lazy'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
	});
	const language = document.documentElement.lang;
	const direction = document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr';
	const trusted = interactions && typeof interactions.nonce === 'string' && /^[a-zA-Z0-9+/_=-]{16,256}$/.test(interactions.nonce) &&
		/^[a-f0-9]{32}$/.test(interactions.channel) && typeof interactions.parentOrigin === 'string';
	const scriptPolicy = trusted ? `; script-src 'nonce-${interactions.nonce}'; script-src-attr 'none'` : '';
	const mediaPolicy = allowImages ? '; media-src https: http:' : '';
	const csp = `default-src 'none'; img-src ${allowImages ? 'https: http:' : "'none'"}${mediaPolicy}; style-src 'unsafe-inline'; ` +
		`base-uri 'none'; form-action 'none'${scriptPolicy}`;
	const link = safeLink(article.link);
	const title = link
		? `<a id="article-title-link" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" ` +
		`title="${escapeHtml(labels.original || 'Open original')}">${escapeHtml(article.title)}</a>`
		: escapeHtml(article.title);
	const script = trusted
		? `<script nonce="${escapeHtml(interactions.nonce)}">(${articleInteractions.toString()})` +
		`(${JSON.stringify(interactions.channel)},${JSON.stringify(interactions.parentOrigin).replaceAll('<', '\\u003c')});</script>`
		: '';
	const byline = labels.byline ?? article.author;
	const metadata = byline ? '<p class="meta article-byline">' + escapeHtml(byline) + '</p>' : '';
	const imageNotice = imagesHiddenByPrivacy
		? '<p class="meta article-image-notice">' + escapeHtml(labels.imagePrivacy || 'Images are hidden by your privacy settings.') + '</p>'
		: '';
	const tags = Array.isArray(article.tags) && article.tags.length
		? '<footer class="article-tags">' + article.tags.slice(0, 20).map(tag =>
			`<a href="#" class="article-tag" data-tag="${escapeHtml(tag)}">#${escapeHtml(tag)}</a>`).join('') + '</footer>'
		: '';
	return `<!doctype html><html lang="${escapeHtml(language)}" dir="${direction}"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta http-equiv="Content-Security-Policy" content="${escapeHtml(csp)}">
<style>html{color-scheme:${palette.dark ? 'dark' : 'light'};background:${palette.surface};color:${palette.text}}
*{box-sizing:border-box}
body{margin:0 auto;padding:max(28px,env(safe-area-inset-top)) max(clamp(18px,5vw,48px),env(safe-area-inset-right))
max(84px,env(safe-area-inset-bottom)) max(clamp(18px,5vw,48px),env(safe-area-inset-left));max-width:${preferences.readingWidth}px;background:${palette.surface};
color:${palette.text};font:${preferences.fontSize}px/${preferences.lineHeight / 100} ${font};overflow-wrap:anywhere;-webkit-font-smoothing:antialiased}
h1{margin:0 0 .45em;font-size:1.65em;line-height:1.38;letter-spacing:-.03em;text-wrap:balance}
h1 a{display:inline-block;min-width:44px;min-height:44px;color:inherit;text-decoration:none;transition:color 140ms ease}
@media(hover:hover){h1 a:hover{color:${palette.accent};text-decoration:underline;text-underline-offset:.12em}}
h2,h3{margin:1.6em 0 .6em;line-height:1.45;letter-spacing:-.015em}
p{margin:1.15em 0}
a{color:${palette.accent};text-decoration:underline;text-underline-offset:.18em;text-decoration-thickness:1px}
img{display:block;max-width:100%;height:auto;margin:1.3em auto;border-radius:${palette.radius}}
audio,video{display:block;width:100%;max-width:100%;margin:1.4em 0;border-radius:${palette.radius};background:${palette.subtle}}
figure{margin:1.4em 0;max-width:100%}
figure img{margin:0 auto .6em}
figcaption{text-align:center;line-height:1.5}
code{padding:.14em .4em;background:${palette.subtle};border-radius:4px;font-size:.86em;font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace}
pre{padding:16px;background:${palette.subtle};color:${palette.text};border:1px solid ${palette.line};border-radius:${palette.radius};
overflow:auto;white-space:pre;overflow-wrap:normal;font-size:.85em;line-height:1.55}
pre code{padding:0;background:transparent;border-radius:0;font-size:1em}
blockquote{margin:1.3em 0;padding:10px 20px;background:${palette.subtle};border-inline-start:3px solid ${palette.accent};
border-radius:0 ${palette.radius} ${palette.radius} 0}
blockquote>p:first-child{margin-top:0}blockquote>p:last-child{margin-bottom:0}
table{display:block;max-width:100%;margin:1.4em 0;overflow:auto;border-collapse:collapse;font-size:.92em}
td,th{padding:8px;border:1px solid ${palette.line}}
th{background:${palette.subtle};color:${palette.text};font-weight:600}
hr{margin:2em 0;border:0;border-top:1px solid ${palette.line}}
svg{display:none}
ul,ol{padding-inline-start:1.5em;margin:1.1em 0}li{margin:.4em 0}
.meta,figcaption{font-size:.8em;color:${palette.muted}}
.article-byline{margin:0 0 1.6em;padding-bottom:1.1em;border-bottom:1px solid ${palette.line};line-height:1.5}
.article-image-notice{padding:10px 14px;background:${palette.subtle};border-radius:${palette.radius};margin-bottom:1.4em}
.article-tags{margin-top:2.2em;padding-top:1.2em;border-top:1px solid ${palette.line};display:flex;flex-wrap:wrap;gap:8px}
.article-tag{display:inline-flex;align-items:center;padding:4px 10px;background:${palette.subtle};color:${palette.muted};border:1px solid ${palette.line};
border-radius:999px;font-size:.78em;text-decoration:none;transition:color 120ms ease,border-color 120ms ease}
@media(hover:hover){.article-tag:hover{color:${palette.accent};border-color:${palette.accent};text-decoration:none}}
*:focus-visible{outline:2px solid currentColor;outline-offset:3px}
@media(max-height:480px){body{padding-top:max(10px,env(safe-area-inset-top))}h1{margin-block:.35em .4em}}
@media(forced-colors:active){html,body,pre,th{background:Canvas;color:CanvasText}
.meta,figcaption{color:CanvasText}a{color:LinkText}pre,td,th,hr{border-color:CanvasText}blockquote{border-color:LinkText}}
</style></head><body dir="auto"><h1>${title}</h1>${metadata}${imageNotice}${template.innerHTML}${tags}${script}</body></html>`;
}
