#!/usr/bin/env bash
# UNDERTALE 미니앱을 GitHub Pages 로 배포한다.
#   https://keonhokum-hub.github.io/UNDERTALE/
# 사용법: bash deploy.sh   (이 폴더 = 사이트 루트)
#   · main : 소스 보관용 브랜치
#   · gh-pages : Pages 가 실제로 서빙하는 브랜치
set -uo pipefail
OWNER=keonhokum-hub
REPO=UNDERTALE
cd "$(dirname "$0")" || exit 1

echo "== 0. repo check =="
gh repo view "$OWNER/$REPO" --json name,url,visibility 2>&1 || { echo "REPO MISSING"; exit 2; }

echo "== 1. commit & push main =="
[ -d .git ] && git rev-parse --git-dir >/dev/null 2>&1 || { git init -b main; }
git add -A
git diff --cached --quiet || git commit -m "deploy: $(date -u +%Y-%m-%dT%H:%MZ)"
( git remote remove origin 2>/dev/null; true )
git remote add origin "https://github.com/$OWNER/$REPO.git" 2>/dev/null
git push -u origin main 2>&1 | tail -4

echo "== 2. push gh-pages =="
git rev-parse --verify gh-pages >/dev/null 2>&1 || git branch gh-pages
git push -f origin gh-pages 2>&1 | tail -4

echo "== 3. enable Pages (gh-pages /) =="
gh api -X POST "/repos/$OWNER/$REPO/pages" \
  -f 'source[branch]=gh-pages' -f 'source[path]=/' 2>&1 | head -5
gh api -X PUT "/repos/$OWNER/$REPO/pages" \
  -f 'source[branch]=gh-pages' -f 'source[path]=/' 2>&1 | head -5
echo "-- pages state --"
gh api "/repos/$OWNER/$REPO/pages" --jq '{status,html_url,source}' 2>&1 | head -5

echo "== 4. poll live URL =="
URL="https://$OWNER.github.io/$REPO/"
for i in $(seq 1 18); do
  code=$(curl -s -o /dev/null -w '%{http_code}' -m 10 --compressed "$URL")
  echo "attempt $i: HTTP $code"
  [ "$code" = "200" ] && break
  sleep 5
done
echo "FINAL: $URL -> HTTP $code"
