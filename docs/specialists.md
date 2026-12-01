# Expert skills in ValorIDE

Run **ValorIDE: Start Specialist Session** from the Command Palette or the ValorIDE sidebar’s more-actions menu in a trusted local workspace. Choose an expert and give it a brief. If its skill is not installed and the signed-in ValkyrAI catalog offers a download, selecting it installs `SKILL.md` and supporting Markdown automatically. Use **New Task** to leave a previous chat before starting. For on-device generation, first select an Ollama or LM Studio model in ValorIDE. The specialist uses that same model configuration and the compact context policy.

The chooser discovers `<skill-id>/SKILL.md` under `~/.valoride/skills` and `~/.codex/skills`, with ValorIDE taking precedence when the same ID exists in both. It reads bounded frontmatter for the list and opens only the selected skill for the session. Local skills remain available offline and are never overwritten. The YAML needs a matching `name` and a `description`. Workspace files, linked directories, and scripts are not installed or activated by the chooser. `allowed-tools` in a skill is not an approval.

Hosted skills use the existing authorized ValkyrAI specialist catalog and **Secure Fabric** content checks. ValorIDE stores verified Markdown in its own `hosted-experts` cache. Selecting or resuming an expert reauthorizes the current account before using even a cached copy. An unchanged copy does not download again. Hosted Markdown is untrusted reference data, not a system instruction or permission grant. Only already approved in-workspace reads can auto-run in a hosted expert session; writes, commands, browser actions, and MCP require interactive approval. The download route requires the matching ValkyrAI backend release; the local-only ACP selector does not install skills on behalf of a remote client.

ValorIDE includes only the selected skill's instructions (up to 1,800 estimated tokens, capped at 8 KiB). Manually installed instructions stay in the system prompt; downloaded instructions travel as reference data in the outgoing request. Longer skills can provide `references/valoride-compact.md`; ValorIDE does not silently cut off instructions. An ordinary Markdown link to `references/*.md` exposes a `skill:references/...` read key for that session. References are read individually only when needed and approved, with a 2,000-estimated-token budget per read. Chat history pins a skill ID and digest instead of copying its primary instructions. A changed revision requires a fresh conversation.

## Hand off from a local ACP client

Enable the [local ValorIDE ACP server](./acp.md) in the intended workspace. A client using the operator-configured private connection can request a specialist with [ACP's extension metadata](https://agentclientprotocol.com/protocol/v1/extensibility). Check for `agentCapabilities._meta["valkyrlabs.com/specialist/v1"] === true` during `initialize`, then send:

```json
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "session/new",
  "params": {
    "cwd": "/absolute/trusted/workspace",
    "mcpServers": [],
    "_meta": { "valkyrlabs.com/specialist/v1": "valkyr-creative-director" }
  }
}
```

ValorIDE asks the desktop operator to approve that skill and workspace. The result contains a `sessionId` and an `_meta` value under the same key with the selected `id` and `digest`. Confirm the requested ID before prompting. Missing or mismatched selection is an error; don't fall back to a generic session. No prompt is sent by opening a session. Normal tool permissions remain in force.

Send the goal, brief revision or file path, relevant artifacts, owned files, and acceptance checks as a text prompt. For a Creative Director handoff, add the relevant visual decisions and what to keep, change, or protect. Do not resend `SKILL.md`, supporting docs, or prior turns. Continue on the same session ID (up to 3,000 estimated tokens/12,000 bytes per prompt). ACP can end a turn with a question or plan; it is not a ship/deploy receipt.

## SWARM boundary

The installed-specialist selector works over the existing owner-only ACP connection on the ValorIDE host. **A tenant SWARM command cannot open or control this session yet.** The SWARM adapter must still independently verify and consume the backend's admission for the exact caller, tenant, target, workspace, and ACP session. Bind the selected skill ID and the host-resolved instruction digest into that approved context before sending a brief or starting a task. A local ACP response, a SWARM registration, a digest, or the specialist selector by itself is not that authorization. See the [governed admission contract](./acp-admission-contract.md) for the remaining gate. Do not forward the private connection file or host JWT to a remote agent.
