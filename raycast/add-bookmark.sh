#!/bin/bash

# Required parameters:
# @raycast.schemaVersion 1
# @raycast.title Add Bookmark
# @raycast.mode silent

# Optional parameters:
# @raycast.icon 🔖
# @raycast.argument1 { "type": "text", "placeholder": "URL ~category | title" }
# @raycast.packageName Bookmark Hub

# Documentation:
# @raycast.description Add a link to Bookmark Hub. Title is fetched from the page automatically. Append " ~category" (repeat for multiple categories) to file it and/or " | title" to set a custom title instead, e.g. "https://example.com ~Reading ~Wishlist | 3Z Link".

urlencode() {
  local string="$1" length=${#1} out="" c
  for ((i = 0; i < length; i++)); do
    c="${string:i:1}"
    case "$c" in
      [a-zA-Z0-9.~_-]) out+="$c" ;;
      *) printf -v hex '%%%02X' "'$c"; out+="$hex" ;;
    esac
  done
  echo "$out"
}

trim() {
  echo -n "$1" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//'
}

input="$1"
category=""
title=""

# Parse "~category" and "| title" in either order. The URL is always the part
# before the first delimiter; category/title are each delimited by the other.
has_pipe=0; has_tilde=0
[[ "$input" == *"|"* ]] && has_pipe=1
[[ "$input" == *"~"* ]] && has_tilde=1

if [[ $has_pipe -eq 1 && $has_tilde -eq 1 ]]; then
  before_pipe="${input%%|*}"
  before_tilde="${input%%~*}"
  if [[ ${#before_tilde} -lt ${#before_pipe} ]]; then
    # order: URL ~category | title
    after="${input#*~}"
    category="${after%%|*}"
    title="${after#*|}"
    input="$before_tilde"
  else
    # order: URL | title ~category
    after="${input#*|}"
    title="${after%%~*}"
    category="${after#*~}"
    input="$before_pipe"
  fi
elif [[ $has_pipe -eq 1 ]]; then
  title="${input#*|}"
  input="${input%%|*}"
elif [[ $has_tilde -eq 1 ]]; then
  category="${input#*~}"
  input="${input%%~*}"
fi

# trim surrounding whitespace
url="$(trim "$input")"
category="$(trim "$category")"
title="$(trim "$title")"

if [[ -z "$url" ]]; then
  echo "No URL provided."
  exit 1
fi

# assume https if no scheme was given
if [[ ! "$url" =~ ^[a-zA-Z][a-zA-Z0-9+.-]*:// ]]; then
  url="https://$url"
fi

query="url=$(urlencode "$url")"
if [[ -n "$category" ]]; then
  # A category segment can contain multiple "~name" tokens (e.g. "wishlist ~career");
  # split on "~" and add one "category=" param per name so all of them get applied.
  IFS='~' read -ra category_parts <<< "~$category"
  for part in "${category_parts[@]}"; do
    part="$(trim "$part")"
    [[ -n "$part" ]] && query="$query&category=$(urlencode "$part")"
  done
fi
if [[ -n "$title" ]]; then
  query="$query&title=$(urlencode "$title")"
fi

open "bookmarkhub://add?$query"
