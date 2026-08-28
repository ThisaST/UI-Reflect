#!/bin/bash
AB=./node_modules/.bin/agent-browser
URLS=(
"https://example.com/"
"https://en.wikipedia.org/wiki/Web_accessibility"
"https://news.ycombinator.com/"
"https://developer.mozilla.org/en-US/docs/Web/HTML"
"https://playwright.dev/docs/aria-snapshots"
"https://en.wikipedia.org/wiki/Alan_Turing"
"https://en.wikipedia.org/wiki/Internet"
"http://books.toscrape.com/"
"https://quotes.toscrape.com/"
"https://the-internet.herokuapp.com/"
"https://openlibrary.org/"
"https://nodejs.org/en"
"https://getbootstrap.com/docs/5.3/getting-started/introduction/"
"https://webscraper.io/test-sites/e-commerce/allinone"
"https://en.wiktionary.org/wiki/serendipity"
"https://www.selenium.dev/selenium/web/web-form.html"
"https://www.iana.org/"
"https://developer.mozilla.org/en-US/"
)
i=0
for u in "${URLS[@]}"; do
  i=$((i+1))
  slug=$(echo "$u" | sed 's|https\?://||; s|/|_|g; s|_$||' | cut -c1-60)
  echo "[$i/${#URLS[@]}] $u"
  $AB open "$u" >/dev/null 2>&1 || { echo "  OPEN FAILED"; continue; }
  sleep 1
  $AB snapshot            > "ab-out/${slug}.full.txt" 2>/dev/null
  $AB snapshot -c         > "ab-out/${slug}.compact.txt" 2>/dev/null
  $AB snapshot -i -c      > "ab-out/${slug}.interactive.txt" 2>/dev/null
  $AB snapshot -i -c -u   > "ab-out/${slug}.interactive-urls.txt" 2>/dev/null
  echo "  full=$(wc -c < ab-out/${slug}.full.txt) compact=$(wc -c < ab-out/${slug}.compact.txt) inter=$(wc -c < ab-out/${slug}.interactive.txt)"
done
echo "COLLECTION DONE"
