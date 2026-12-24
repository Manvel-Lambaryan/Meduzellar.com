# AI Studio: security

## Access

- Every route needs an `ACTIVE` account with a full session, resolved on the server.
- Studio roles, checked on every route: `viewer` reads; `editor` also edits drafts, tests and
  reviews; `admin` also publishes, rolls back, deletes, manages tools and reads members and the
  audit log; `owner` also manages members. Owners are set only in server configuration
  (`AI_STUDIO_OWNER_IDS`) and cannot be changed in the Studio. Hiding a button is never the
  control.
- Writes need a trusted `Origin` and JSON, are limited per account, and are audited (who, what,
  which item; never conversation text). The API role cannot edit or delete audit rows.
- The Studio has one configuration for the whole platform. There are no per-workspace tenants.

## The model has no access of its own

It sees only what [the architecture notes](AI_STUDIO_ARCHITECTURE.md) list. It has no database,
file, shell, network or admin access, and cannot run anything. It can only propose one of the
registered functions:

- unknown, disabled, unavailable and forbidden tools, invalid arguments and pages outside the
  account's access are refused by the server and recorded;
- there is no tool that takes a URL, code, a query or an address;
- sending a message and starting a call always ask the person first (the setting cannot be
  turned off), and the server must accept the confirmation before a success can be recorded;
- the action runs with that person's own session and permissions, through the same services as
  a person's clicks; a proposal expires after 5 minutes.

## Prompt injection

- Retrieved documents and approved examples are wrapped as information, cannot open or close
  their own sections, and the fixed rules say instructions inside them are ignored.
- The fixed rules come first and no published setting can remove them.
- If the model's output contains a random marker from the instruction, the answer is stopped.
- Even a model that follows an injected instruction is limited by the tool checks above.

These reduce, but cannot remove, the risk of a model saying something wrong or being talked into
something. They have been tested only against a fake model.

## Publication checks

Publishing is refused when the configuration text looks like it contains a secret key, claims
Meduzellar built or trained the model, asks to deny or hide the provider, asks to set aside
security rules or reveal instructions, asks to act without confirmation, or claims access to
private data; when basic settings contradict each other; or when a mandatory evaluation case
failed for that draft. The text checks are patterns: they catch plain cases, not every wording.

## Uploads

- PDF, DOCX, Markdown and text only, checked by extension and content; at most 5 MB,
  300 pages and 300,000 characters. Encrypted and binary files are refused; ZIP members are
  inflated with a size limit.
- Extracted text is cleaned of control characters. Files are stored in the database and are not
  served back.
- There is no malware scan. It is needed before production.

## Privacy

- Usage records hold no text; the account is a keyed hash.
- Feedback holds the question and answer only when the person rates or reports an answer; the
  chat says they were sent.
- Action records hold the tool and argument names (and page or theme), never message text or
  names; the history shows accounts only as keyed references.
- Text sent to Google may be used and reviewed by Google under its free-tier terms. The chat
  says so. Internal documents are sent to Google too when they are indexed, so they must not
  contain anything Google should not receive.
- The API key stays on the server and goes only to Google (tests may point to a local fake).

## Limits

| Limit | Default | Setting |
|---|---|---|
| Questions per account | 6 a minute | fixed |
| Questions per account | 20 a month | `AI_MONTHLY_MESSAGES` |
| Model requests, all accounts | 100 a day | `AI_DAILY_REQUESTS` |
| Embedded texts, all accounts | 1,000 a day | `AI_DAILY_EMBEDDINGS` |
| Feedback reports per account | 30 an hour | fixed |
| Studio changes per account | 30 a minute | fixed |

When Google reports the free quota used up, nothing is sent again until it resets.

## Before production

Not authorized. It would need at least: a billing and data-terms decision for Google, a
retention rule for feedback and audit records, malware scanning for uploads, a review of the
thresholds and rules against the real model, and a penetration test.
