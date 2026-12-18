#!/usr/bin/env bash
# Run one of the roles in .claude/agents/ on the Claude or Codex CLI, so a lead
# on either one can hand work, especially reviews, to the other model.
#
#   tools/agent.sh <claude|codex> <role> <brief-file>    prints the role's report
#   tools/agent.sh codex --check                         only checks Codex usage
#
# Runs in the current worktree. Exits 75 when Codex usage is at or above
# AGENT_USAGE_LIMIT percent (default 90): use the other model instead. Claude
# has no local usage record, so a Claude limit shows up as a failed run.
# Codex runs with the permissions in ~/.codex/config.toml.
set -euo pipefail

die() { echo "agent.sh: $*" >&2; exit 1; }
usage="usage: agent.sh <claude|codex> <role> <brief-file> | agent.sh codex --check"

# Codex logs its rate limits with every turn. Windows that have since reset count as unused.
check_codex_usage() {
  local limit="${AGENT_USAGE_LIMIT:-90}" used
  used=$(find "${CODEX_HOME:-$HOME/.codex}/sessions" -name '*.jsonl' -mtime -8 \
      -exec grep -h '"rate_limits":{' {} + 2>/dev/null \
    | jq -Rrn '
        [inputs | fromjson? | select(.payload.rate_limits.limit_id? == "codex")]
        | max_by(.timestamp) | .payload.rate_limits // {}
        | [.primary, .secondary | select(. != null and .resets_at > now) | .used_percent]
        | max // 0 | floor') || used=""
  if [ -z "$used" ]; then
    echo "agent.sh: Codex usage unknown, continuing" >&2
  elif [ "$used" -ge "$limit" ]; then
    echo "agent.sh: Codex usage is at ${used}% (limit ${limit}%)" >&2
    exit 75
  else
    echo "agent.sh: Codex usage is at ${used}%" >&2
  fi
}

tree_state() {
  {
    git rev-parse HEAD
    git status --porcelain
    git diff HEAD
    git ls-files -z --others --exclude-standard | xargs -0r sha256sum
  } | sha256sum
}

[ $# -ge 2 ] || die "$usage"
cli="$1" role="$2" brief="${3:-}"
case "$cli" in claude | codex) ;; *) die "$usage" ;; esac
command -v "$cli" >/dev/null || die "$cli is not installed"
if [ "$role" = --check ]; then
  [ "$cli" = codex ] || die "$usage"
  check_codex_usage
  exit 0
fi

[ -f "$brief" ] || die "brief not found: $brief"
brief=$(realpath "$brief")
cd "$(git rev-parse --show-toplevel)"
role_file=".claude/agents/$role.md"
[ -f "$role_file" ] || die "unknown role: $role"

before=$(tree_state)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

if [ "$cli" = codex ]; then
  check_codex_usage
  {
    awk 'body; /^---$/ && ++n == 2 { body = 1 }' "$role_file"
    printf '\n# Assignment\n\n'
    cat "$brief"
  } >"$tmp/prompt"
  codex exec -m "${AGENT_CODEX_MODEL:-gpt-6.3-astra}" -c model_reasoning_effort=medium \
    -o "$tmp/report" - <"$tmp/prompt" >"$tmp/log" 2>&1 \
    || { tail -n 20 "$tmp/log" >&2; die "codex failed"; }
  cat "$tmp/report"
else
  args=(--agent "$role")
  case "$role" in
    *-reviewer) args+=(--permission-mode dontAsk --allowedTools Read Grep Glob
      "Bash(git status:*)" "Bash(git diff:*)" "Bash(git log:*)" "Bash(git show:*)" "Bash(git blame:*)"
      "Bash(git ls-files:*)" "Bash(git merge-base:*)" "Bash(ls:*)" "Bash(cat:*)" "Bash(grep:*)") ;;
    *) args+=(--permission-mode "${AGENT_CLAUDE_PERMISSION_MODE:-acceptEdits}") ;;
  esac
  claude -p "${args[@]}" <"$brief" || die "claude failed"
fi

case "$role" in
  *-reviewer)
    [ "$before" = "$(tree_state)" ] \
      || echo "agent.sh: WARNING: the worktree changed during a read-only review" >&2 ;;
esac
