# Messenger media and files: decision and implementation (MA-DEC-038, 2026-12-12)

**Status:** owner-requested, development only, in one-to-one conversations. Production refuses
media (`readMediaConfig` returns `null` when `production`), because there is no reviewed private
object store and no malware scanner. It must not be switched on there without both and a
separate authorization that names MA-DEC-038. Messages and files are encrypted at rest with a
server-held key. This is **not** end-to-end encryption.

## What people can do

- Attach up to 10 files to one message (pictures, video, audio, documents), with an optional
  caption that can be edited or removed later.
- See progress, cancel, and retry uploads; uploads resume part by part (4 MB parts).
- Open pictures and video in a viewer, play audio inline, download files, and browse the
  conversation's gallery.
- Forward media and voice messages (the original author is not revealed).
- Delete for everyone: the file's data key is shredded and the stored object is removed.

## Rules the server enforces

- **Accepted types** by extension _and_ content signature (magic bytes), never by the client's
  claimed type: jpg, jpeg, png, webp, gif, heic, avif, mp4, m4v, mov, webm, mp3, m4a, aac, ogg,
  oga, opus, wav, flac, pdf, docx, xlsx, pptx, zip, txt, log, md, csv, tsv, json. Executables
  (PE, ELF, Mach-O, shortcuts, OLE) are refused whatever their name.
- **Limits** (`mediaLimits` in `apps/api/src/messenger/media-types.ts`): pictures 20 MB, video
  100 MB, audio 50 MB, files 100 MB, 10 attachments per message, 30 open uploads per account,
  2 GB quota per account, uploads expire after 24 hours, picture size ≤ 50 megapixels and
  16 384 px a side. The limits are conservative development values sized below the web proxy's
  10 MB body limit; `MESSENGER_MEDIA_MAX_FILE_MB` and `MESSENGER_MEDIA_QUOTA_MB` can lower them.
- **Pictures** are re-encoded on the server (metadata, including location, is removed), with a
  preview and a thumbnail. Animations above the pixel budget keep the first frame only.
- **Scanning:** every file passes a scanner before it can be sent. Development uses a test
  scanner that recognizes only the EICAR test string, so that the quarantine path is exercised.
  `requireScanner` refuses the test scanner in production.
- **Storage:** each object is encrypted with AES-256-GCM under its own data key; the key is
  wrapped by the Messenger key. Development stores objects on local disk
  (`MESSENGER_MEDIA_DIR`, default `.local/messenger-media`).
- **Access:** only conversation members can download (`GET messages/:id/attachments/:id/:variant`),
  through the cookie session, with `Cache-Control: private, no-store` and a download
  disposition for files. A non-member gets 404. Blocking applies as it does to text.

## Data

Migration `20261212000200_messenger_media` (additive): `messenger.media_object` and
`messenger.message_attachment`, owned by `mdz_owner_messenger`. No cross-schema keys.

## Not authorized by this record

Groups, channels, video calls, AI processing of media (description, transcription, translation),
public links, end-to-end encryption, production storage, retention periods.

## Production blockers

1. A private S3-compatible object store with server-side encryption and no public URLs.
2. A real malware scanner and its failure policy.
3. Retention and deletion periods (see `message-retention/`).
4. The Messenger host (MR-B1 KMS, MR-B2 socket host).
