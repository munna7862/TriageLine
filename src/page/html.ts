/** HTML that is safe by construction: every value in a `html` template is escaped, unless it is HTML itself. */
export class Html {
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}

type Value = string | number | null | undefined | false | Html | Value[];

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function render(value: Value): string {
  if (value === null || value === undefined || value === false) return '';
  if (value instanceof Html) return value.text;
  if (Array.isArray(value)) return value.map(render).join('');
  return escapeHtml(String(value));
}

/** Attribute values must stand in double quotes. */
export function html(strings: TemplateStringsArray, ...values: Value[]): Html {
  return new Html(strings.map((part, index) => part + (index < values.length ? render(values[index]) : '')).join(''));
}

/** A link for https:, http: and relative addresses. Anything else becomes plain text. */
export function link(address: string | null | undefined, text: string): Html {
  const allowed = address && (/^https?:\/\//i.test(address) || (!/^[a-z][a-z0-9+.-]*:/i.test(address) && !/^[\\/]{2}/.test(address) && !/[\u0000-\u0020]/.test(address)));
  return allowed ? html`<a href="${address}">${text}</a>` : html`${text}`;
}
