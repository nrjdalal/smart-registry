#!/bin/bash

repos=(
  "https://github.com/shadcn-ui/ui shadcn apps/v4"
  "https://github.com/nrjdalal/the-next-starter the-next-starter ."
  "https://github.com/nrjdalal/zerostarter zerostarter web/next"
  "https://github.com/tremorlabs/tremor tremor ."
  "https://github.com/stefan-karger/solid-ui solid-ui apps/docs"
  "https://github.com/kokonut-labs/kokonutui kokonutui . -i registry --remove-prefix kokonutui"
)

if [ "$1" == "clear" ]; then
  rm -rf ~/.junk
fi

npm run build || exit 1

failed=()

process() {
  local link=$1
  local name=$2
  local workdir=$3

  local junkdir

  junkdir=$([ "$USER" = "nrjdalal" ] && echo "$HOME/.junk" || mktemp -d /tmp/smart-registry.XXXXXXX)

  [ ! -d "$junkdir/$name" ] && npx gitpick@latest $link $junkdir/$name

  rm -rf $junkdir/$name${workdir:+/$workdir}/public/r
  if node dist/bin/index.js -c $junkdir/$name${workdir:+/$workdir} ${@:4}; then
    mkdir -p public-test/$name
    rsync -a --delete $junkdir/$name${workdir:+/$workdir}/public/r/ public-test/$name
  else
    failed+=("$name")
  fi
}

for repo in "${repos[@]}"; do
  process $repo
done

if [ ${#failed[@]} -gt 0 ]; then
  echo "failed to build: ${failed[*]}" >&2
  exit 1
fi
