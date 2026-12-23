---
"@fujocoded/remark-capitalize-titles": patch
---

Words that keep going after a bold, italic, or link no longer result in a stray
capital mid-word. For example, `**word**s` stays `**Word**s` instead of `**Word**S`.