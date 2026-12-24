import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod/v4';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createTools } from './tools.js';
const mode = process.env.UNSIGNED_MCP_MODE || 'demo';
if (!['demo','live'].includes(mode)) throw new Error('UNSIGNED_MCP_MODE must be demo or live');
const privateDir = resolve(fileURLToPath(new URL('./private', import.meta.url)));
const tools = createTools({
  demo: mode === 'demo',
  async loadThemes() {
    const parsed = JSON.parse(await readFile(resolve(privateDir, 'themes.local.json'), 'utf8'));
    if (!Array.isArray(parsed.themes)) throw new Error('Invalid safe themes export');
    return parsed.themes;
  },
  async saveDraft(draft) {
    await mkdir(privateDir, { recursive: true, mode: 0o700 });
    await writeFile(resolve(privateDir, `draft-${randomUUID()}.json`), JSON.stringify(draft,null,2)+'\n', { mode: 0o600, flag: 'wx' });
  }
});
const server = new McpServer({ name: 'unsigned', version: '1.0.0' });
const reply = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
/** Refuse unknown argument names. When a name is unknown or a required one is missing, list the usable names. */
function strictInput(shape) {
  const names = Object.entries(shape).map(([name, field]) => `${name} (${field.safeParse(undefined).success ? 'optional' : 'required'})`);
  return z.strictObject(shape).refine(() => false, {
    error: names.length ? `This tool takes only: ${names.join(', ')}.` : 'This tool takes no arguments. Call it with {}.',
    when: ({ issues }) => issues.some(issue => issue.code === 'unrecognized_keys' || issue.input === undefined),
  });
}
const safe = (fn, error) => async args => { try { return reply(await fn(args)); } catch { return { ...reply({ error }), isError: true }; } };
server.registerTool('get_themes', {
  description: `Aggregated themes and respondent bands only. No individual responses or below-threshold themes.${mode === 'demo' ? ' DEMO MODE: the themes are fictional samples, not team data. Say so when you report them.' : ''}`,
  inputSchema: strictInput({}), annotations: { readOnlyHint: true, openWorldHint: false }
}, safe(tools.get_themes, 'No valid theme snapshot. An administrator exports it with Admin, Settings, Export safe themes for MCP, and saves it as mcp/private/themes.local.json.'));
server.registerTool('draft_check_in_question', {
  description: 'Return an administrator request as an editable draft. No inference.',
  inputSchema: strictInput({ request: z.string().trim().min(1).max(240) }), annotations: { readOnlyHint: true, openWorldHint: false }
}, safe(tools.draft_check_in_question, 'Request rejected. Use 1 to 240 characters of plain text.'));
server.registerTool('schedule_check_in', {
  description: 'Save a LOCAL draft only. No scheduling, publishing or external writes. Human confirmation is required.',
  inputSchema: strictInput({ question: z.string().trim().min(1).max(240), proposed_date: z.iso.date('Use a real calendar date as YYYY-MM-DD, for example 2027-01-08.') }),
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
}, safe(tools.schedule_check_in, 'Draft not saved. Use a real calendar date as YYYY-MM-DD and 1 to 240 characters of question text. If both are right, mcp/private/ is not writable.'));
await server.connect(new StdioServerTransport());
