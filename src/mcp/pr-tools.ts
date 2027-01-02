import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import type { PrCreateArgs, PrUpdateArgs, PrValidateArgs } from '../pr/args.js'
import { createPullRequest } from '../pr/create-pull.js'
import type { PrDeps } from '../pr/deps.js'
import { PrToolError } from '../pr/gh-client.js'
import { updatePullRequest } from '../pr/update-pull.js'
import { validatePullRequest } from '../pr/validate-pull.js'

export { PR_CREATE_TOOL, PR_UPDATE_TOOL, PR_VALIDATE_TOOL } from './pr-schemas.js'

async function toolResult(result: Promise<object>): Promise<CallToolResult> {
  try {
    const value = await result
    return {
      content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
      structuredContent: { ...value },
    }
  } catch (err) {
    const structured =
      err instanceof PrToolError ? { code: err.code, ...err.details } : { code: 'unexpected-error' }
    return {
      content: [{ type: 'text', text: (err as Error).message }],
      structuredContent: structured,
      isError: true,
    }
  }
}

// Each function checks every argument itself, so the client's raw object can go in as it is.

export async function handlePrValidate(
  args: Record<string, unknown>,
  deps: PrDeps,
): Promise<CallToolResult> {
  return await toolResult(validatePullRequest(args as unknown as PrValidateArgs, deps))
}

export async function handlePrCreate(
  args: Record<string, unknown>,
  deps: PrDeps,
): Promise<CallToolResult> {
  return await toolResult(createPullRequest(args as unknown as PrCreateArgs, deps))
}

export async function handlePrUpdate(
  args: Record<string, unknown>,
  deps: PrDeps,
): Promise<CallToolResult> {
  return await toolResult(updatePullRequest(args as unknown as PrUpdateArgs, deps))
}
