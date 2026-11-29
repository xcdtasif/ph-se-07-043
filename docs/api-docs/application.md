# Application

An **application** is someone's bid for a [job posting](job-posting.md): their name, email, phone
number and a PDF CV. Anyone who isn't an active employee can apply, once per email per posting,
while it's `OPEN`, logged in or not:

- **Logged in:** the form goes straight in, with the account's email.
- **Not logged in:** the email is confirmed first. [Send Application Code](#send-application-code)
  emails a 6-digit code, [Verify Application Code](#verify-application-code) turns it into an
  `applicationToken` good for an hour, and the form is sent with that token.

Every application gets a secret `statusToken`. The **status link**,
`CLIENT_URL/applications/status/<statusToken>`, is emailed when the application is saved and with
every review. Whoever holds it can [see the application](#get-application-status) and
[pay its fee](payment.md#pay-application-fee), so a visitor never needs an account. A logged-in
user also sees every application made with their email under
[Get My Applications](#get-my-applications), including ones sent before they signed up.

An application starts as `PAYMENT_PENDING` and becomes `SUBMITTED` once the posting's
`applicationFee` is [paid](payment.md#pay-application-fee). An admin then reviews it; admins do
all the hiring.

```
PAYMENT_PENDING ─► SUBMITTED ─► SHORTLISTED ─► HIRED
                       │             │
                       └─────────────┴──────► REJECTED
```

Hiring makes the account with the applicant's email an employee of the posting's role and zone. If
there's no such account, one is made then, without a password, and the hire email says how to log
in: with Google if the email is a Google account, or by setting a password through
[forgot password](auth.md#forgot-password). Each review is emailed to the applicant and written to
the audit log.

## Endpoints

`:name` is a path param, `?…` means query params and `{…}` means a request body. Details are in each section.

| Name                                                          | Endpoint                                             | Access                     |
| ------------------------------------------------------------- | ---------------------------------------------------- | -------------------------- |
| [Send Application Code](#send-application-code)               | `POST /api/v1/job-postings/:id/applications/otp {…}` | Public                     |
| [Verify Application Code](#verify-application-code)           | `POST /api/v1/job-postings/:id/applications/verify`  | Public                     |
| [Apply](#apply)                                               | `POST /api/v1/job-postings/:id/applications`         | Public or logged in        |
| [Get Application Status](#get-application-status)             | `GET /api/v1/applications/status/:token`             | Public, with a status link |
| [Pay Application Fee](payment.md#pay-application-fee)         | `POST /api/v1/applications/status/:token/pay`        | Public, with a status link |
| [Get My Applications](#get-my-applications)                   | `GET /api/v1/applications/me?…`                      | Authenticated              |
| [Get Job Posting Applications](#get-job-posting-applications) | `GET /api/v1/job-postings/:id/applications?…`        | Admin                      |
| [Update Application Status](#update-application-status)       | `PATCH /api/v1/applications/:id/status {…}`          | Admin                      |

The endpoints that take a login token can also answer:

| Status | When              | Message                        |
| ------ | ----------------- | ------------------------------ |
| 401    | Token rejected    | See [Tokens](auth.md#tokens)   |
| 403    | Account is banned | `Your account has been banned` |

On [Apply](#apply) the login is optional, but a token that is sent must be valid.

## Application Object

`status` is `PAYMENT_PENDING`, `SUBMITTED`, `SHORTLISTED`, `HIRED` or `REJECTED`. `cvUrl` opens the
CV; its id is random, so only those given the link can find it. `statusToken` makes the status
link. `jobPosting.applicationFee` is the fee to pay, in whole taka.

```json
{
  "id": "0b7e6d5c-4a3b-4c2d-9e1f-a2b3c4d5e6f7",
  "status": "PAYMENT_PENDING",
  "name": "Rahim Uddin",
  "email": "rahim@example.com",
  "phone": "01712345678",
  "cvUrl": "https://res.cloudinary.com/erh5watf/image/upload/v1795782394/gridline/cvs/gh8ijlyu4x3jpq6ppx4l.pdf",
  "statusToken": "pV3h0Yk9cXl2b1Jt8sQe4uWm7nAz6dFg",
  "createdAt": "2026-11-27T12:00:00.000Z",
  "updatedAt": "2026-11-27T12:00:00.000Z",
  "jobPosting": {
    "id": "6a1f3c2e-4b5d-4e6f-8a9b-0c1d2e3f4a5b",
    "title": "Line Technician, Mirpur",
    "role": "TECHNICIAN",
    "applicationFee": 500,
    "zone": { "id": "37f69231-a572-48a7-ad56-308f66d4a720", "name": "Mirpur", "code": "MIR" }
  }
}
```

---

## Send Application Code

`POST /api/v1/job-postings/:id/applications/otp {…}` · Public

A visitor's first step: emails a 6-digit code for this posting, valid for 10 minutes. A new
request replaces the old code. Five wrong tries cancel it.

If the email already applied for this posting, no code is sent; the status link is emailed again
instead and the answer is `409`, so a lost link can be recovered the same way. Limited to 5
requests per IP and email per hour.

**Body**

| Field            | Type   | Rules                                                       |
| ---------------- | ------ | ----------------------------------------------------------- |
| `email`          | string | Required; a valid email, trimmed and lowercased             |
| `turnstileToken` | string | Required; the Cloudflare Turnstile token from the bot check |

**Example**

```json
{
  "email": "rahim@example.com",
  "turnstileToken": "XXXX.DUMMY.TOKEN.XXXX"
}
```

```json
{ "email": "rahim@example.com", "expiresInSeconds": 600 }
```

**Responses**

| Status | When                                       | Message                                                               |
| ------ | ------------------------------------------ | --------------------------------------------------------------------- |
| 200    | Success                                    | `Code sent; check your email`                                         |
| 400    | No bot-check token, or it failed           | See [Bot Check](auth.md#bot-check)                                    |
| 400    | Validation failed                          | `Validation of params failed` / `Validation of body failed`           |
| 403    | The email belongs to an active employee    | `Employees can't apply for jobs`                                      |
| 404    | No job posting with this id, or deleted    | `Job posting not found`                                               |
| 409    | The posting is closed or past its deadline | `This job posting is closed`                                          |
| 409    | Already applied with this email            | `You already applied for this job; we've emailed you its status link` |
| 429    | Over 5 requests in an hour                 | `Too many requests, try again in N seconds`                           |
| 502    | The email couldn't be sent                 | `Couldn't send the code, try again`                                   |

---

## Verify Application Code

`POST /api/v1/job-postings/:id/applications/verify {…}` · Public

Checks the code and returns an `applicationToken`, which [Apply](#apply) takes as proof of the
email. It's good for an hour, for this posting only. The code is used up. Limited to 10 tries per
IP and email per 10 minutes.

**Body**

| Field   | Type   | Rules                                    |
| ------- | ------ | ---------------------------------------- |
| `email` | string | Required; the email the code was sent to |
| `otp`   | string | Required; 6 digits                       |

**Example**

```json
{
  "email": "rahim@example.com",
  "otp": "123456"
}
```

```json
{
  "email": "rahim@example.com",
  "applicationToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9…",
  "expiresInSeconds": 3600
}
```

**Responses**

| Status | When                                     | Message                                                                |
| ------ | ---------------------------------------- | ---------------------------------------------------------------------- |
| 200    | Success                                  | `Email confirmed; fill in the application`                             |
| 400    | Validation failed                        | `Validation of params failed` / `Validation of body failed`            |
| 400    | No code waiting (expired, used, or none) | `Code expired or not requested, ask for a new one`                     |
| 400    | Wrong code                               | `Wrong code, N tries left`; the fifth: `Wrong code, ask for a new one` |
| 400    | A sixth try in parallel                  | `Too many wrong codes, ask for a new one`                              |
| 429    | Over 10 tries in 10 minutes              | `Too many requests, try again in N seconds`                            |

---

## Apply

`POST /api/v1/job-postings/:id/applications` · Public or logged in

Applies for an open posting and returns the [application](#application-object), `PAYMENT_PENDING`.
A logged-in user applies with their account's email and sends no `applicationToken`; a visitor
sends the token from [Verify Application Code](#verify-application-code). The status link is
emailed once the application is saved.

The body is `multipart/form-data`. Every check runs before the CV is uploaded, so a refused
application stores no file. Limited to 20 tries per IP per hour, failed ones included; over the
limit returns `429 Too many requests, try again in N seconds` with a `Retry-After` header.

**Body** (`multipart/form-data`)

| Field              | Type | Rules                                                                                                            |
| ------------------ | ---- | ---------------------------------------------------------------------------------------------------------------- |
| `name`             | text | Required; 2–100 characters, trimmed                                                                              |
| `phone`            | text | Required; a Bangladeshi mobile number like `01712345678`. Spaces, dashes and a `+88` prefix are dropped          |
| `cv`               | file | Required; one PDF, 2 MB at most. Sent as `application/pdf` and must be a real PDF (the file starts with `%PDF-`) |
| `applicationToken` | text | A visitor's token from Verify Application Code; ignored when logged in                                           |

**Example**

```
name=Rahim Uddin
phone=01712345678
cv=@cv.pdf;type=application/pdf
applicationToken=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9…
```

**Responses**

| Status | When                                               | Message                                                     |
| ------ | -------------------------------------------------- | ----------------------------------------------------------- |
| 201    | Success                                            | `Application saved; pay the fee to submit it`               |
| 400    | Validation failed                                  | `Validation of params failed` / `Validation of body failed` |
| 400    | The body isn't a readable multipart form           | `Send the form as multipart/form-data`                      |
| 401    | Not logged in and no `applicationToken`            | `Confirm your email first`                                  |
| 401    | The token expired, or was made for another posting | `Your email confirmation expired; confirm your email again` |
| 403    | An active employee                                 | `Employees can't apply for jobs`                            |
| 404    | No job posting with this id, or deleted            | `Job posting not found`                                     |
| 409    | The posting is closed or past its deadline         | `This job posting is closed`                                |
| 409    | Already applied with this email                    | `You already applied for this job`                          |
| 429    | Over 20 tries in an hour                           | `Too many requests, try again in N seconds`                 |
| 502    | Cloudinary didn't take the CV                      | `Couldn't upload your CV; try again`                        |

---

## Get Application Status

`GET /api/v1/applications/status/:token` · Public, with a status link

Returns the [application](#application-object) whose `statusToken` is `:token`. The status page
shows it, with a pay button while it's `PAYMENT_PENDING`.

**Example**

`GET /api/v1/applications/status/pV3h0Yk9cXl2b1Jt8sQe4uWm7nAz6dFg`

**Responses**

| Status | When                                             | Message                            |
| ------ | ------------------------------------------------ | ---------------------------------- |
| 200    | Success                                          | `Application fetched successfully` |
| 400    | `token` isn't 20–128 letters, digits, `-` or `_` | `Validation of params failed`      |
| 404    | No application with this token                   | `Application not found`            |

---

## Get My Applications

`GET /api/v1/applications/me?…` · Authenticated

Lists the [applications](#application-object) made with the caller's email, logged in or not,
newest first. `meta` holds `page`, `limit` and `total`.

**Query**

| Param          | Rules                                                              | Default |
| -------------- | ------------------------------------------------------------------ | ------- |
| `page`         | Integer ≥ 1                                                        | `1`     |
| `limit`        | Integer 1–50                                                       | `10`    |
| `status`       | `PAYMENT_PENDING`, `SUBMITTED`, `SHORTLISTED`, `HIRED`, `REJECTED` | —       |
| `jobPostingId` | Job posting UUID; the caller's application for it, if any          | —       |

**Example**

`GET /api/v1/applications/me?status=PAYMENT_PENDING&page=1&limit=10`

**Responses**

| Status | When              | Message                             |
| ------ | ----------------- | ----------------------------------- |
| 200    | Success           | `Applications fetched successfully` |
| 400    | Validation failed | `Validation of query failed`        |

---

## Review Application Object

What a reviewer sees: the [application](#application-object) without its `statusToken`, plus
`reviewedBy` (who made the last review, or `null`), and `employee` (the employee row a hire
created, or `null`). `jobPosting` carries `vacancies` instead of the fee.

```json
{
  "id": "0b7e6d5c-4a3b-4c2d-9e1f-a2b3c4d5e6f7",
  "status": "HIRED",
  "name": "Customer 02",
  "email": "customer02@example.com",
  "phone": "01712345678",
  "cvUrl": "https://res.cloudinary.com/erh5watf/image/upload/v1795782394/gridline/cvs/gh8ijlyu4x3jpq6ppx4l.pdf",
  "createdAt": "2026-11-25T12:00:00.000Z",
  "updatedAt": "2026-11-27T09:30:00.000Z",
  "reviewedBy": { "id": "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a", "name": "Admin 01" },
  "employee": {
    "id": "7f6e5d4c-3b2a-4c1d-8e9f-0a1b2c3d4e5f",
    "role": "TECHNICIAN",
    "zoneId": "37f69231-a572-48a7-ad56-308f66d4a720"
  },
  "jobPosting": {
    "id": "6a1f3c2e-4b5d-4e6f-8a9b-0c1d2e3f4a5b",
    "title": "Line Technician, Mirpur",
    "role": "TECHNICIAN",
    "vacancies": 3,
    "zone": { "id": "37f69231-a572-48a7-ad56-308f66d4a720", "name": "Mirpur", "code": "MIR" }
  }
}
```

---

## Get Job Posting Applications

`GET /api/v1/job-postings/:id/applications?…` · Admin

Lists a posting's paid applications as [review application objects](#review-application-object),
oldest first; ones still waiting for the fee aren't shown. `meta` holds `page`, `limit` and `total`.

**Query**

| Param    | Rules                                           | Default  |
| -------- | ----------------------------------------------- | -------- |
| `page`   | Integer ≥ 1                                     | `1`      |
| `limit`  | Integer 1–50                                    | `10`     |
| `status` | `SUBMITTED`, `SHORTLISTED`, `HIRED`, `REJECTED` | All four |

**Example**

`GET /api/v1/job-postings/6a1f3c2e-4b5d-4e6f-8a9b-0c1d2e3f4a5b/applications?status=SUBMITTED`

**Responses**

| Status | When                                    | Message                                                      |
| ------ | --------------------------------------- | ------------------------------------------------------------ |
| 200    | Success                                 | `Applications fetched successfully`                          |
| 400    | Validation failed                       | `Validation of params failed` / `Validation of query failed` |
| 403    | Not an admin                            | `You don't have permission to do this`                       |
| 404    | No job posting with this id, or deleted | `Job posting not found`                                      |

---

## Update Application Status

`PATCH /api/v1/applications/:id/status {…}` · Admin

Reviews an application and returns the
[review application object](#review-application-object). A `SUBMITTED` application can be
shortlisted or rejected, a `SHORTLISTED` one hired or rejected; `HIRED` and `REJECTED` are final.
The applicant gets an email after the change is saved; if the email fails, the change stands.

Hiring, in one transaction with the status change and both audit rows (`APPLICATION_STATUS_CHANGED`,
`EMPLOYEE_HIRED`):

- the posting must have a vacancy left (hires on one posting run one at a time)
- for a Zone Manager posting, the zone must have no active Zone Manager
- the applicant must not already be an active employee
- finds the account with the applicant's email, or makes one without a password, with the
  application's name and phone; an existing account without a phone gets the application's
- creates its employee row with the posting's role and zone; an existing account keeps its login
  and gets the new role on its next request

The hire email differs by whether the account existed: log in as usual, or log in with Google (if
the email is a Google account) or set a password through forgot password.

**Body**

| Field    | Type   | Rules                                |
| -------- | ------ | ------------------------------------ |
| `status` | string | `SHORTLISTED`, `REJECTED` or `HIRED` |

**Example**

```json
{
  "status": "HIRED"
}
```

**Responses**

| Status | When                                      | Message                                                                      |
| ------ | ----------------------------------------- | ---------------------------------------------------------------------------- |
| 200    | Success                                   | `Application status updated successfully`                                    |
| 400    | Validation failed                         | `Validation of params failed` / `Validation of body failed`                  |
| 403    | Not an admin                              | `You don't have permission to do this`                                       |
| 404    | No application with this id               | `Application not found`                                                      |
| 409    | The fee isn't paid                        | `This application's fee isn't paid yet`                                      |
| 409    | Already `HIRED` or `REJECTED`             | `This application is already hired` / `This application is already rejected` |
| 409    | Shortlisting a shortlisted application    | `This application is already shortlisted`                                    |
| 409    | Hiring a `SUBMITTED` application          | `Shortlist this application before hiring`                                   |
| 409    | Another reviewer changed it first         | `This application was just changed by someone else; refresh and try again`   |
| 409    | Hiring, no vacancy left                   | `The vacancy is filled` / `All N vacancies are filled`                       |
| 409    | Hiring a Zone Manager, the zone has one   | `This zone already has a Zone Manager`                                       |
| 409    | Hiring someone who is already an employee | `This applicant is already an employee`                                      |
