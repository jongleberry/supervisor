# Unblocking

Clearing blocked agents is a first-class duty. The supervisor notices a blocked agent and gets it
moving, and does not do the agent's work.

## Sources

- **Intake reports:** an agent that hit something outside its lane (see
  [on-demand intake](../SKILL.md#step-4---on-demand-intake)).
- **Agents' messages:** a session says it is waiting on another repository, a tool, a permission,
  or an answer.
- **Stalled items in `routed`:** a routed item with no PR, no reply, and no claim after one full
  sweep. Check GitHub and the live sessions each sweep; store nothing new. A routed item that carries an issue is also re-checked until the
  issue has an owner (see [when the owner answers with an issue](delegations.md#when-the-owner-answers-with-an-issue)).
  When the owner reports it finished or it is closed, mark it done with
  `supervisor state annotate-route --match <text> --done [--note <text>]`; skip done records.

## Clearing

- **Owned elsewhere:** route the item to the right owner (see [delegations](delegations.md)), with
  one message and a `routed` record.
- **No owner:** dispatch a worker, within `sweepCap.dispatches`.
- **A decision:** ask the user, with the blocker first and the options.

Report a stalled item once, deduped through `escalations` (key `stalled:<owner>/<repo>:<item>`).
A message that unblocks an agent carries no authority and widens neither a delegation, the merge
policy, nor the stop switch.
