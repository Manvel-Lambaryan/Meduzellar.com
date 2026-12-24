# AI Studio: knowledge and retrieval

## From a file or article to passages

1. An article is typed, or a PDF, DOCX, Markdown or text file is uploaded and its text
   extracted ([limits](AI_STUDIO_SECURITY.md#uploads)). The same content twice is refused.
2. Every save is a new version. Only the published version is indexed.
3. Publishing splits the text along headings and paragraphs, then sentences, into passages
   (1,200 characters with 150 overlap by default; at most 500 per document). Each keeps its
   heading path.
4. Each passage is embedded (`gemini-embedding-2`, 768 dimensions; `gemini-embedding-001` can be
   chosen). If embedding fails, publication fails and the live version stays as it was. Without
   a key, passages are stored for keyword search only.
5. Archiving or deleting removes the passages at once. Changing the chunk settings or the
   pipeline is applied with "reindex"; documents that need it are counted on the Overview.

## Search

- Only published, not archived documents. The public chat sees only `members` documents;
  `internal` documents are never used there. The Playground can include them.
- With a question vector: cosine similarity (HNSW). Without one: full-text search on the
  meaningful words, with word starts so inflected forms match.
- Up to 40 candidates, then: similarity at least 0.5 (keyword: at least two of the question's
  words), no duplicate text, at most 6 passages and 8,000 characters. All are settings.
- The model is told to answer about Meduzellar from these passages and to say when they do not
  cover a question. The answer lists the documents it was given.
- The Studio's retrieval test shows every candidate with its score and why it was skipped.

## Approved answers

Checked before retrieval: an exact match of the normalized question first, then close meaning
(threshold 0.88, or the answer's own). Several matches: higher priority, then closer, then
newer. Effective dates are respected. A short follow-up (under 48 characters, after an
earlier question) is searched together with that question and doesn't use a close-meaning
answer. "Reference" answers (and close ones below the threshold, from 0.7, at most 3) are
given to the model as examples. The Studio's match tester shows which answer would be chosen
and why.

## Not yet verified

All thresholds are starting values. Similarity was tested only with a fake embedding that
compares words, so meaning-based matching and Armenian and Russian quality need tuning with the
real model.
