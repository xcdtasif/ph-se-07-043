# Payment

A **payment** is one Stripe Checkout session in `bdt`, for an [application](application.md)'s fee
or an approved [service request](service-request.md)'s fee. Paying turns an application from
`PAYMENT_PENDING` into `SUBMITTED`, and applies a service request (`COMPLETED`).

Only Stripe's signed webhook changes a payment's `status`. `COMPLETED` submits the application or
applies the request; `FAILED` means the session expired unpaid, and the user can pay again. A `PENDING` payment's
checkout stays open for 35 minutes.

## Endpoints

`:name` is a path param, `?…` means query params and `{…}` means a request body. Details are in each section.

| Name                                                  | Endpoint                                      | Access                        |
| ----------------------------------------------------- | --------------------------------------------- | ----------------------------- |
| [Pay Application Fee](#pay-application-fee)           | `POST /api/v1/applications/status/:token/pay` | Public, with a status link    |
| [Pay Service Fee](service-request.md#pay-service-fee) | `POST /api/v1/service-requests/:id/pay`       | Authenticated, its requester  |
| [Get My Payments](#get-my-payments)                   | `GET /api/v1/payments/me?…`                   | Authenticated                 |
| [Download Invoice](#download-invoice)                 | `GET /api/v1/payments/:id/invoice`            | Authenticated, payer or Admin |
| [Get All Payments](#get-all-payments)                 | `GET /api/v1/admin/payments?…`                | Admin                         |
| [Stripe Webhook](#stripe-webhook)                     | `POST /api/v1/stripe/webhook`                 | Stripe (signed)               |

The endpoints for users can also answer:

| Status | When              | Message                        |
| ------ | ----------------- | ------------------------------ |
| 401    | Token rejected    | See [Tokens](auth.md#tokens)   |
| 403    | Account is banned | `Your account has been banned` |

Get All Payments also answers `403 You don't have permission to do this` to anyone but an admin.

Stripe's own failures answer `429 Payment provider is busy, try again`,
`503 Payment provider unavailable` or `502 Payment provider error`.

## Payment Object

`amount` is in whole taka: the posting's or the request's fee when the checkout opened. `paidAt`
and `invoiceNumber` are set once it's `COMPLETED`. One of `application` and `serviceRequest` is set,
showing where that application or request stands; the other is `null`.

```json
{
  "id": "af1b0647-d118-43e3-9bec-68edc4a75021",
  "amount": 500,
  "currency": "bdt",
  "status": "COMPLETED",
  "paidAt": "2026-11-27T13:34:40.909Z",
  "invoiceNumber": "GL-20261127-AF1B0647",
  "createdAt": "2026-11-27T13:28:16.817Z",
  "updatedAt": "2026-11-27T13:34:40.911Z",
  "application": {
    "id": "103c8c36-1679-4a8c-b7dc-9aba90bec514",
    "status": "SUBMITTED",
    "jobPosting": {
      "id": "260af440-251c-451f-959e-28d01c965982",
      "title": "Line Technician, Mirpur",
      "role": "TECHNICIAN",
      "zone": { "id": "ebab1cc6-4368-4767-b2f1-460cc8e371b3", "name": "Mirpur", "code": "MIR" }
    }
  },
  "serviceRequest": null
}
```

A service request's payment:

```json
{
  "id": "2f70b45c-8d1e-4b6a-9c3f-1a2b3c4d5e6f",
  "amount": 1500,
  "currency": "bdt",
  "status": "COMPLETED",
  "paidAt": "2026-11-28T12:15:20.000Z",
  "invoiceNumber": "GL-20261128-2F70B45C",
  "createdAt": "2026-11-28T12:15:10.000Z",
  "updatedAt": "2026-11-28T12:15:20.000Z",
  "application": null,
  "serviceRequest": {
    "id": "5b9e7c1d-2a3f-4e8b-9d6c-0f1e2a3b4c5d",
    "type": "CONNECTION",
    "status": "COMPLETED",
    "area": { "id": "a9f2a0dc-1c48-48da-81ad-0bb50e91bbfe", "name": "Mirpur 10, Block A" }
  }
}
```

---

## Pay Application Fee

`POST /api/v1/applications/status/:token/pay` · Public, with a status link

Opens the checkout for the fee of the application whose `statusToken` is `:token`, so whoever holds
the [status link](application.md) can pay, with or without an account. Returns the `PENDING`
[payment](#payment-object) plus `checkoutUrl`, Stripe's hosted page to pay on. While a checkout is
still open, the same one comes back, so someone who closed the tab or clicked twice has one payable
session. The posting must still be open. Stripe brings the payer back to the status page,
`CLIENT_URL/applications/status/<token>`, with `?paid=1` after paying; the application is
`SUBMITTED` once the webhook arrives, usually within seconds. Limited to 20 tries per IP per hour.

Test card: `4242 4242 4242 4242`, any future expiry date, any CVC.

**Example**

`POST /api/v1/applications/status/pV3h0Yk9cXl2b1Jt8sQe4uWm7nAz6dFg/pay`

**Responses**

| Status | When                                       | Message                                     |
| ------ | ------------------------------------------ | ------------------------------------------- |
| 200    | Success                                    | `Checkout ready; open checkoutUrl to pay`   |
| 400    | `token` isn't a status link's              | `Validation of params failed`               |
| 404    | No application with this token             | `Application not found`                     |
| 409    | Not `PAYMENT_PENDING` any more             | `This application's fee is already paid`    |
| 409    | The posting is closed or past its deadline | `This job posting is closed`                |
| 409    | Paid, and the webhook hasn't arrived yet   | `Your payment is being processed`           |
| 429    | Over 20 tries in an hour                   | `Too many requests, try again in N seconds` |
| 502    | Stripe gave no checkout page               | `Couldn't create a checkout session`        |

---

## Get My Payments

`GET /api/v1/payments/me?…` · Authenticated

Lists the caller's [payments](#payment-object), newest first: their service requests' and those of
every application made with their email, logged in or not. `meta` holds `page`, `limit` and
`total`. The success page, where Stripe returns after a service fee, finds its payment with `sessionId`, the `session_id` Stripe put in its
URL.

**Query**

| Param       | Rules                                   | Default |
| ----------- | --------------------------------------- | ------- |
| `page`      | Integer ≥ 1                             | `1`     |
| `limit`     | Integer 1–50                            | `10`    |
| `status`    | `PENDING`, `COMPLETED` or `FAILED`      | —       |
| `sessionId` | 1–255 characters; a Checkout session id | —       |

**Example**

`GET /api/v1/payments/me?sessionId=cs_test_a0UWQuWodrjTS2Pn21vvW0Dn1KfTCCUKW1HlDf1uNXtTViz5NppsbH1qjR`

**Responses**

| Status | When              | Message                         |
| ------ | ----------------- | ------------------------------- |
| 200    | Success           | `Payments fetched successfully` |
| 400    | Validation failed | `Validation of query failed`    |

---

## Download Invoice

`GET /api/v1/payments/:id/invoice` · Authenticated, payer or Admin

Returns the invoice of a `COMPLETED` payment as a PDF (`Content-Type: application/pdf`), saved as
`invoice-<invoiceNumber>.pdf`. An application's payer is the account with its email. It's the same invoice the webhook emails to the payer, built afresh
on each request, so a lost email doesn't lose the invoice. Errors answer in JSON as usual.

**Example**

`GET /api/v1/payments/af1b0647-d118-43e3-9bec-68edc4a75021/invoice`

**Responses**

| Status | When                              | Message                                   |
| ------ | --------------------------------- | ----------------------------------------- |
| 200    | Success                           | The PDF, no JSON body                     |
| 400    | `id` isn't a UUID                 | `Validation of params failed`             |
| 403    | Someone else's payment, not Admin | `This payment isn't yours`                |
| 404    | No payment with this id           | `Payment not found`                       |
| 409    | `PENDING` or `FAILED`             | `Only a completed payment has an invoice` |

---

## Get All Payments

`GET /api/v1/admin/payments?…` · Admin

Lists every [payment](#payment-object), newest first, with who paid: the applicant's `name` and
`email` on `application`, the requester's account as `user` on `serviceRequest`. `meta` holds `page`, `limit` and `total`.

**Query**

| Param    | Rules                                                                                | Default |
| -------- | ------------------------------------------------------------------------------------ | ------- |
| `page`   | Integer ≥ 1                                                                          | `1`     |
| `limit`  | Integer 1–50                                                                         | `10`    |
| `status` | `PENDING`, `COMPLETED` or `FAILED`                                                   | —       |
| `search` | 1–100 characters; part of the payer's name or email, or the invoice number, any case | —       |
| `from`   | First day the checkout opened on (Dhaka), like `2026-11-01`                          | —       |
| `to`     | Last day, on or after `from`                                                         | —       |

**Example**

`GET /api/v1/admin/payments?status=COMPLETED&search=customer01&from=2026-11-01&to=2026-11-30`

```json
[
  {
    "id": "ac655c71-b6dc-4d48-84be-f740622f7400",
    "amount": 1000,
    "currency": "bdt",
    "status": "COMPLETED",
    "paidAt": "2026-11-26T16:01:14.152Z",
    "invoiceNumber": "GL-20261126-AC655C71",
    "createdAt": "2026-11-26T15:59:14.152Z",
    "updatedAt": "2026-11-26T16:01:14.152Z",
    "application": {
      "id": "d408d62d-a866-4334-a2b4-7b9e07f18536",
      "status": "SHORTLISTED",
      "jobPosting": {
        "id": "0e19bb13-cd46-444f-b961-95386d510a88",
        "title": "Zone Manager, Uttara",
        "role": "ZONE_MANAGER",
        "zone": { "id": "e7eb61e2-89f3-4967-8a4f-5039a23416a9", "name": "Uttara", "code": "UTT" }
      },
      "name": "Customer 01",
      "email": "customer01@example.com"
    },
    "serviceRequest": null
  }
]
```

**Responses**

| Status | When              | Message                         |
| ------ | ----------------- | ------------------------------- |
| 200    | Success           | `Payments fetched successfully` |
| 400    | Validation failed | `Validation of query failed`    |

---

## Stripe Webhook

`POST /api/v1/stripe/webhook` · Stripe (signed)

Called by Stripe, not by clients: the `Stripe-Signature` header is checked against the raw body
with `STRIPE_WEBHOOK_SECRET`. `checkout.session.completed` (paid) marks the payment `COMPLETED` with
its `invoiceNumber` and, in the same transaction with the audit log entries, submits the application
or applies the service request (creates the customer, or switches its area, address and meter). It
then emails the payer the [invoice](#download-invoice) PDF, and for a request a "done" email; a
failed email is only logged. A request cancelled while its checkout was open stays cancelled.
`checkout.session.expired` marks it `FAILED`. Stripe retries deliveries, so an event for a payment
that's no longer `PENDING` changes nothing and sends no second email. Locally, `pn stripe:listen` forwards the events here.

**Responses**

| Status | When                                 | Message                          |
| ------ | ------------------------------------ | -------------------------------- |
| 200    | Processed, or nothing left to change | `Webhook processed successfully` |
| 400    | No `Stripe-Signature` header         | `Invalid webhook request`        |
| 400    | The signature doesn't match the body | `Invalid webhook signature`      |
