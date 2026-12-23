import type { Tool } from '@modelcontextprotocol/sdk/types.js'
import { PROVENANCE_ROLES } from '../pr/provenance.js'
import { MAX_TITLE_LENGTH, REQUIRED_SECTIONS } from '../pr/validate.js'

const TITLE_RULES = `A single line of at most ${MAX_TITLE_LENGTH} characters that describes the change, not only an issue reference.`
const BODY_RULES = `Must have these sections, each non-empty: ${REQUIRED_SECTIONS.map(({ heading }) => `\`## ${heading}\``).join(', ')}. Leave out the provenance section: it is added from \`provenance\`.`

const PROVENANCE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['harness', 'version', 'models', 'session', 'role'],
  description:
    'Claim provenance values. The supervisor config decides which extra fields the repository needs; pass their values in `fields`.',
  properties: {
    harness: { type: 'string', description: 'Harness name (for example claude-code).' },
    version: { type: 'string', description: 'Harness version.' },
    models: {
      type: 'array',
      minItems: 1,
      items: { type: 'string' },
      description: 'Model or models used.',
    },
    session: {
      type: 'string',
      description:
        "Agent session identifier: the harness's own id (from `supervisor session-ids`, its `session`).",
    },
    ids: {
      type: 'object',
      additionalProperties: { type: 'string' },
      description:
        'Every other id the session has, by kind (the `ids` of `supervisor session-ids --json`, run in your shell: claude-local, claude-cloud, codex-thread, agy-conversation, grok-session, herdr-pane, herdr-workspace, machine). Optional; the herdr pane, workspace and machine default from the MCP server environment.',
    },
    role: {
      type: 'string',
      enum: [...PROVENANCE_ROLES],
      description: 'Claim role: author or shepherd.',
    },
    fields: {
      type: 'object',
      additionalProperties: { type: 'string' },
      description:
        'Values by name for the extra provenance fields the supervisor config requires for this repository. Each one is required and no other name is accepted. `pr_validate` lists the names in `provenanceFields`, after the five core ones.',
    },
  },
} as const

export const PR_VALIDATE_TOOL: Tool = {
  name: 'pr_validate',
  description:
    'Validate a pull request title, description, and provenance section against the supervisor PR rules and the configured provenance fields for the repository scope before pushing.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['repository', 'title', 'body'],
    properties: {
      repository: { type: 'string', description: 'Target repository as <owner>/<repo>.' },
      title: { type: 'string', description: `Pull request title. ${TITLE_RULES}` },
      body: { type: 'string', description: `Pull request description Markdown. ${BODY_RULES}` },
      pr: {
        type: 'integer',
        minimum: 1,
        description:
          'Existing pull request number. Also audits open issues its removals may supersede and the milestone it completes.',
      },
      provenance: PROVENANCE_SCHEMA,
      provenanceSection: {
        type: 'string',
        description:
          'Raw provenance section Markdown (opening marker and field lines) to validate instead of structured provenance.',
      },
    },
  },
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
}

export const PR_CREATE_TOOL: Tool = {
  name: 'pr_create',
  description:
    'Validate and open a pull request on GitHub, strip any credentials before writing, add one fixed-format provenance section, collapsed in a details block, to the description using the scope provenance fields from supervisor config, and inherit the linked issue milestone and projects.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['repository', 'head', 'title', 'body', 'provenance'],
    properties: {
      repository: { type: 'string', description: 'Target repository as <owner>/<repo>.' },
      head: { type: 'string', description: 'Head branch containing the changes.' },
      base: { type: 'string', description: 'Base branch (defaults to repository default branch).' },
      title: { type: 'string', description: `Pull request title. ${TITLE_RULES}` },
      body: { type: 'string', description: `Pull request description Markdown. ${BODY_RULES}` },
      draft: { type: 'boolean', description: 'Open as a draft pull request.' },
      issue: {
        type: 'integer',
        minimum: 1,
        description: 'Linked issue number in repository for milestone and project inheritance.',
      },
      provenance: PROVENANCE_SCHEMA,
    },
  },
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
}

export const PR_UPDATE_TOOL: Tool = {
  name: 'pr_update',
  description:
    'Validate and update a pull request description on GitHub, strip any credentials before writing, replace the single provenance section in the description (adding it when missing, and reading the current description, minus any `gh event listen` hint, when no body is given) using the scope provenance fields from supervisor config, and inherit the linked issue milestone and projects.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['repository', 'pr', 'provenance'],
    properties: {
      repository: { type: 'string', description: 'Target repository as <owner>/<repo>.' },
      pr: { type: 'integer', minimum: 1, description: 'Pull request number.' },
      title: { type: 'string', description: `Updated pull request title. ${TITLE_RULES}` },
      body: {
        type: 'string',
        description: `Updated pull request description Markdown. ${BODY_RULES}`,
      },
      issue: {
        type: 'integer',
        minimum: 1,
        description: 'Linked issue number in repository for milestone and project inheritance.',
      },
      provenance: PROVENANCE_SCHEMA,
    },
  },
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  },
}
