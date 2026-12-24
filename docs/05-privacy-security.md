# 5. Privacy and security

This describes what the software does today. **It is not legal advice and not a statement that BODY ID complies with
GDPR or any other law.** The open points at the end need a data protection lawyer before real customers use it.

## What is stored

| Data | Where | Kept |
|---|---|---|
| Name, email, scrambled password, date of the 18+ confirmation | Database | Until the account is deleted. 7 days if the email address is never confirmed |
| Height, weight, measurements, body shape, skin, hair and eye colour | Database | Until the body or account is deleted |
| Front and side photo for a scan | Encrypted file | Deleted right after measuring, 24 hours at most |
| Photo for try-on pictures, and the pictures made from it | Encrypted file | 30 days at most. The pictures go when the photo goes |
| 3D results | Encrypted file | 90 days, or until the try-on is removed from the list |
| List of products a person tried on, with size and colour | Database | Until they remove an entry or delete the account |
| Looks, wardrobe, products a person added | Database, pictures as encrypted files | Until deleted |
| One press on a shop button | Database | 30 days |
| Shop statistics, without any link to a person | Database | 400 days |
| Everything of a guest who uses a demo body | Both | 2 days |

A job runs every ten minutes and deletes what has expired.

The app shows a painted base layer on the avatar. It never renders the body undressed.

## Permissions

Each one is asked for separately, is never ticked in advance, and can be withdrawn under **Settings**. Withdrawing
deletes the data that depended on it.

| Permission | Needed for |
|---|---|
| Store body measurements | The avatar and size advice |
| Store photos | Photo try-on, body scan |
| Send scan photos to the scan service | Body scan. Names the company |
| Send the photo to the photo service | AI pictures. Names the company |

A permission to send something out counts for one company. If you connect another one, people are asked again. Every
change is kept as a new row with the version of the text.

Body data and photos are not used to train models. There is no permission for it either.

## Who receives what

| Recipient | Receives |
|---|---|
| Shop | Product, progress of the visit, chosen size and colour. No identity, no body data, not whether two visits were the same person. Product pictures load from the shop's server, which sees an IP address like any website does |
| FASHN, if connected | The photo and the product picture. No name, email or measurements |
| Bodygram, if connected | Front and side photo, height, weight, age, body type. Age is not stored by BODY ID |
| Resend, if connected | Email address and the text of the email |
| Your hosting, database and storage companies | What is stored with them. Files are encrypted before they get there, the database is not |

According to its documentation, FASHN deletes a result returned this way after 60 minutes. What Bodygram keeps, and how
long both keep the photos sent to them, has to be settled in the contract.

## Protection

- **Files** are encrypted with AES-256-GCM before they are written. The key is only on the server
  (`BODYID_ENCRYPTION_KEY`). Each file is bound to its owner and name, so files cannot be swapped.
- **Uploaded photos** are decoded and saved again, which removes location and other hidden data.
- **Passwords** are stored with scrypt. Login attempts are limited. A new password signs out all other devices.
- **Email addresses** of new accounts are confirmed with a 6-digit code before anything about a body can be stored. A code
  works for 15 minutes and 5 tries. This needs a mail service; accounts made without one are not asked.
- **Shop secrets, one-time links, password links and email codes** are stored as hashes only. Links from shops work once and
  expire after 15 minutes.
- **Addresses** never contain personal data.
- **Other websites** cannot act for a signed-in person: changes need a request from BODY ID itself. Pages have a strict
  content security policy and cannot be embedded.
- **Product pictures** are fetched by the server, never from internal addresses.
- **Logs** show the address of a failed request and the error, never the data that was sent. Values are removed from
  database errors. Sessions store no IP address.
- **Secret keys** of outside services are only read on the server. None is sent to the browser or the phone app.

Access between people, shops and guests is tested in `apps/web/test/access.test.ts`, deletion and expiry in
`privacy.test.ts`, sending data out in `providers.test.ts`, email codes in `confirm.test.ts`.

## What a person can do alone

Download everything (one file, plus the avatar as a 3D file), correct measurements, withdraw a permission, remove a single
try-on, delete the body, delete the account. Deletion is immediate in the database and the file storage.

## Adults only

Accounts require the confirmation to be 18 or older. This is a declaration, not a check. Guests cannot upload photos or
enter measurements.

## Open points before real customers

Legal, for a lawyer:

- [ ] Legal basis, and whether body measurements and photos count as special categories of data
- [ ] Data protection impact assessment. Likely needed, because photos of bodies are processed
- [ ] Privacy notice with your name and contact. The page in the app is a draft and says so
- [ ] Contracts with every company that processes data, and transfers outside the EU
- [ ] AI Act Article 50: AI pictures carry a visible label. Marking inside the file is not built
- [ ] Your role towards shops: separate controllers, or something else

Technical:

- [ ] Connect a mail service. Without it nobody can recover a password, and email addresses are not confirmed
- [ ] Two-factor login, at least for people who manage shops
- [ ] Replacing the encryption key. Today a new key makes old files unreadable
- [ ] Backups: `deploy/backup.sh` keeps 14 days. Deleted data lives on in them, so the privacy notice has to say it
- [ ] An outside security test. So far only the automated tests above were run
- [ ] A plan for data breaches (72 hours to report under GDPR)
