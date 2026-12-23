#!/usr/bin/env bash
# Switch back to an earlier release without building. Takes seconds.
#   rollback.sh           the release that was live before this one
#   rollback.sh <commit>  any kept release
#   rollback.sh --list    what is kept
# It does not undo database migrations, and the next update.sh deploys main again,
# so revert the bad commit and push as well.
set -euo pipefail

# shellcheck source=deploy/lib.sh
. "${NAVISPACES_ROOT:-}/srv/navispaces/deploy/lib.sh"

main() {
  local live target sha
  live=$(live_release)
  if [ "${1:-}" = "--list" ]; then
    for target in "$RELEASES"/*/; do
      target=${target%/}
      [ -f "$target/.built" ] || continue
      if [ "$target" = "$live" ]; then echo "${target##*/}  (live)"; else echo "${target##*/}"; fi
    done
    return 0
  fi

  lock
  if [ -n "${1:-}" ]; then target="$RELEASES/$1"; else target=$(cat "$RELEASES/.previous" 2>/dev/null || true); fi
  [ -n "$target" ] && [ -f "$target/.built" ] || die "no such release. See rollback.sh --list"
  [ "$target" != "$live" ] || die "that release is already live."
  sha=$(cat "$target/RELEASE")

  point_at "$target"
  restart_app
  if ! answers "$target"; then
    point_at "$live"
    restart_app
    serving_again "$live"
    die "the earlier release did not answer, so the current one was put back."
  fi
  echo "$live" >"$RELEASES/.previous"
  purge_cache
  if is_old_code "$target"; then warn "this is the code from before there were releases. Everyone signs in again, and the scheduled jobs fail until a newer release is live."; fi
  echo "rolled back to $sha"
}

main "$@"
