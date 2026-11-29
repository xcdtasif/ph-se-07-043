# Service Request

A **service request** is how a user gets, changes or ends their electricity connection:

| Type            | Who asks                  | Body                 | On completion                                  |
| --------------- | ------------------------- | -------------------- | ---------------------------------------------- |
| `CONNECTION`    | A user with no connection | Area, address, phone | Creates the [customer](customer.md)            |
| `MOVE`          | A customer                | New area and address | Switches area, address and meter               |
| `METER_CHANGE`  | A customer                | Reason               | Switches the meter                             |
| `DISCONNECTION` | A customer                | Reason               | Ends the customer and frees the meter (no fee) |

The request's area decides the zone: the new area for a connection or a move, the customer's own
area otherwise. That zone's Zone Manager approves it with the number of the meter being installed,
or rejects it with a reason. An approved request copies the [fee](#service-fees) for its type and
waits for the user to [pay it](#pay-service-fee); Stripe's webhook then applies it. A disconnection
has no fee and is applied on approval. Nothing is charged before approval, so nothing is refunded.

```
PENDING ─► APPROVED ─► (fee paid) ─► COMPLETED
   │          │
   │          └──► CANCELLED (by the user, before paying)
   ├──► REJECTED (by the Zone Manager)
   ├──► CANCELLED (by the user)
   └──► COMPLETED (a disconnection, on approval)
```

A user has at most one open request (`PENDING` or `APPROVED`). A meter number is a meter's
12-digit hardware serial; it can be approved only while no active customer and no other approved
request holds it, and is free again once its connection ends or its request is cancelled. The user
is emailed when a request is approved, rejected and completed.

## Endpoints

`:name` is a path param, `?…` means query params and `{…}` means a request body. Details are in each section.

| Name                                                    | Endpoint                                         | Access              |
| ------------------------------------------------------- | ------------------------------------------------ | ------------------- |
| [Create Service Request](#create-service-request)       | `POST /api/v1/service-requests {…}`              | Authenticated       |
| [Get My Service Requests](#get-my-service-requests)     | `GET /api/v1/service-requests/me?…`              | Authenticated       |
| [Cancel Service Request](#cancel-service-request)       | `PATCH /api/v1/service-requests/:id/cancel`      | Requester           |
| [Pay Service Fee](#pay-service-fee)                     | `POST /api/v1/service-requests/:id/pay`          | Requester           |
| [Get Zone Service Requests](#get-zone-service-requests) | `GET /api/v1/service-requests?…`                 | Zone Manager, Admin |
| [Approve Service Request](#approve-service-request)     | `PATCH /api/v1/service-requests/:id/approve {…}` | Zone Manager        |
| [Reject Service Request](#reject-service-request)       | `PATCH /api/v1/service-requests/:id/reject {…}`  | Zone Manager        |
| [Get Service Fees](#get-service-fees)                   | `GET /api/v1/service-fees`                       | Public              |
| [Update Service Fee](#update-service-fee)               | `PATCH /api/v1/service-fees/:type {…}`           | Admin               |

Every authenticated endpoint can also answer:

| Status | When              | Message                                |
| ------ | ----------------- | -------------------------------------- |
| 401    | Token rejected    | See [Tokens](auth.md#tokens)           |
| 403    | Account is banned | `Your account has been banned`         |
| 403    | Not the role      | `You don't have permission to do this` |

## Service Request Object

What the requester sees. `customer` is the connection the request changes (null for a
connection); `meterNumber` and `fee` are set on approval.

```json
{
  "id": "7a35b321-c118-46e0-a893-6f137701fafa",
  "type": "MOVE",
  "status": "APPROVED",
  "address": "House 2, Road 9",
  "reason": null,
  "meterNumber": "200000000011",
  "fee": 1000,
  "rejectReason": null,
  "createdAt": "2026-11-28T12:15:36.304Z",
  "updatedAt": "2026-11-28T12:15:40.120Z",
  "area": {
    "id": "a9f2a0dc-1c48-48da-81ad-0bb50e91bbfe",
    "name": "Mirpur 10, Block A",
    "feeder": {
      "id": "7be0f72e-789e-439b-8851-18dadfc29eb5",
      "name": "Mirpur 10",
      "code": "MIR-F01",
      "zone": { "id": "6cd2da83-35ae-4e56-baf6-932ac2a01554", "name": "Mirpur" }
    }
  },
  "customer": {
    "id": "dc5768f1-6e24-47b4-afe3-5883d6fad08a",
    "address": "House 12, Road 4",
    "meterNumber": "100000000001",
    "area": { "id": "e12c3955-a007-460d-8934-7b623ed1a1f7", "name": "Mirpur 10, Block C" }
  }
}
```

A Zone Manager or an admin also gets who asked and who reviewed it:

```json
{
  "user": {
    "id": "720e8262-8a85-4aac-bb94-c5cd80c024d7",
    "name": "Customer 01",
    "email": "customer01@example.com",
    "phone": "01711000001"
  },
  "reviewedBy": { "id": "fad5edde-93c7-460e-ba29-cb6540fc1517", "name": "Zone Manager 01" }
}
```

---

## Create Service Request

`POST /api/v1/service-requests {…}` · Authenticated

Sends a request and returns the [service request](#service-request-object), `PENDING`. A
connection is for a user with no active connection, other than an admin (who covers every zone
and never holds one); the other types need one. The area is locked
until the request is saved, so it can't be deleted meanwhile.

**Body**

| Field     | Type   | Rules                                                                                                                                          |
| --------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `type`    | string | Required; `CONNECTION`, `MOVE`, `METER_CHANGE` or `DISCONNECTION`                                                                              |
| `areaId`  | string | `CONNECTION`, `MOVE`: required, an area UUID                                                                                                   |
| `address` | string | `CONNECTION`, `MOVE`: required, 5–200 characters                                                                                               |
| `phone`   | string | `CONNECTION`: required when the account has no phone; a mobile like `01712345678` (spaces, dashes and `+88` are dropped); saved to the account |
| `reason`  | string | `METER_CHANGE`, `DISCONNECTION`: required, 3–500 characters                                                                                    |

Fields another type doesn't take are refused.

**Examples**

```json
{
  "type": "CONNECTION",
  "areaId": "a9f2a0dc-1c48-48da-81ad-0bb50e91bbfe",
  "address": "House 8, Road 6",
  "phone": "01711000008"
}
```

```json
{
  "type": "METER_CHANGE",
  "reason": "The display is blank"
}
```

**Responses**

| Status | When                                        | Message                                                                |
| ------ | ------------------------------------------- | ---------------------------------------------------------------------- |
| 201    | Success                                     | `Service request sent successfully`                                    |
| 400    | Validation failed                           | `Validation of body failed`                                            |
| 400    | Connection, no phone on the account or body | `Add a phone number so we can reach you`                               |
| 400    | Move to the current area and address        | `That's your current address`                                          |
| 403    | An admin                                    | `An admin can't hold a connection`                                     |
| 403    | Not a connection, and no active connection  | `Request a connection first`                                           |
| 404    | Area doesn't exist or is deleted            | `Area not found`                                                       |
| 409    | Connection, already connected               | `You're already connected`                                             |
| 409    | An open request exists                      | `You already have an open request; cancel it or wait for it to finish` |

---

## Get My Service Requests

`GET /api/v1/service-requests/me?…` · Authenticated

The user's own [service requests](#service-request-object), newest first. `meta` holds `page`,
`limit` and `total`.

**Query params**

| Param    | Rules                                                                   |
| -------- | ----------------------------------------------------------------------- |
| `type`   | Optional; a request type                                                |
| `status` | Optional; `PENDING`, `APPROVED`, `COMPLETED`, `REJECTED` or `CANCELLED` |
| `page`   | Optional; default `1`                                                   |
| `limit`  | Optional; 1–50, default `10`                                            |

**Responses**

| Status | When              | Message                                 |
| ------ | ----------------- | --------------------------------------- |
| 200    | Success           | `Service requests fetched successfully` |
| 400    | Validation failed | `Validation of query failed`            |

---

## Cancel Service Request

`PATCH /api/v1/service-requests/:id/cancel` · Requester

Cancels the user's own `PENDING` or `APPROVED` request and returns it, `CANCELLED`. An approved
request's meter is freed, and a checkout still open for it is expired. A checkout paid at the same
moment changes nothing, since only an `APPROVED` request is applied.

**Responses**

| Status | When                                     | Message                                                          |
| ------ | ---------------------------------------- | ---------------------------------------------------------------- |
| 200    | Success                                  | `Service request cancelled successfully`                         |
| 400    | `id` isn't a UUID                        | `Validation of params failed`                                    |
| 403    | Someone else's request                   | `This request isn't yours`                                       |
| 404    | No request with this id                  | `Service request not found`                                      |
| 409    | Already completed, rejected or cancelled | `This request is already completed` (or `rejected`, `cancelled`) |

---

## Pay Service Fee

`POST /api/v1/service-requests/:id/pay` · Requester

Opens a Stripe Checkout session for an `APPROVED` request's `fee` and returns the
[payment](payment.md#payment-object) with `checkoutUrl`, as
[Pay Application Fee](payment.md#pay-application-fee) does: an open session is reused, and the
request is applied by the webhook once paid.

**Responses**

| Status | When                                 | Message                                      |
| ------ | ------------------------------------ | -------------------------------------------- |
| 200    | Success                              | `Checkout ready; open checkoutUrl to pay`    |
| 400    | `id` isn't a UUID                    | `Validation of params failed`                |
| 403    | Someone else's request               | `This request isn't yours`                   |
| 404    | No request with this id              | `Service request not found`                  |
| 409    | Not `APPROVED`, or no fee            | `Only an approved request's fee can be paid` |
| 409    | Paid; the webhook hasn't arrived yet | `Your payment is being processed`            |
| 502    | Stripe gave no checkout URL          | `Couldn't create a checkout session`         |

---

## Get Zone Service Requests

`GET /api/v1/service-requests?…` · Zone Manager, Admin

Requests in the Zone Manager's zone (an admin: every zone, or `zoneId`), as
[service requests](#service-request-object) with `user` and `reviewedBy`. `meta` holds `page`,
`limit` and `total`.

**Query params**

| Param       | Rules                                                       |
| ----------- | ----------------------------------------------------------- |
| `type`      | Optional; a request type                                    |
| `status`    | Optional; a request status                                  |
| `areaId`    | Optional; an area UUID                                      |
| `zoneId`    | Optional; an admin's filter. A Zone Manager's own zone only |
| `sortOrder` | Optional; by `createdAt`, `asc` or `desc` (default)         |
| `page`      | Optional; default `1`                                       |
| `limit`     | Optional; 1–50, default `10`                                |

**Responses**

| Status | When                                  | Message                                 |
| ------ | ------------------------------------- | --------------------------------------- |
| 200    | Success                               | `Service requests fetched successfully` |
| 400    | Validation failed                     | `Validation of query failed`            |
| 403    | Zone Manager, another zone's `zoneId` | `You can only see your own zone`        |

---

## Approve Service Request

`PATCH /api/v1/service-requests/:id/approve {…}` · Zone Manager

Approves a `PENDING` request in the Zone Manager's zone and returns it with `user` and
`reviewedBy`. A connection, move or meter change gets `meterNumber` and its type's current fee
(`APPROVED`). A disconnection ends the customer at once (`COMPLETED`), with the request's reason as
the end reason. Meter checks run under a lock on the number, so two approvals can't take one meter.

**Body**

| Field         | Type   | Rules                                                                     |
| ------------- | ------ | ------------------------------------------------------------------------- |
| `meterNumber` | string | Exactly 12 digits; required, except for a disconnection, which takes none |

**Example**

```json
{
  "meterNumber": "200000000008"
}
```

**Responses**

| Status | When                                   | Message                                                                |
| ------ | -------------------------------------- | ---------------------------------------------------------------------- |
| 200    | Success                                | `Service request approved successfully`                                |
| 400    | Validation failed                      | `Validation of params failed` / `Validation of body failed`            |
| 400    | No `meterNumber`                       | `Enter the meter being installed`                                      |
| 400    | A disconnection with `meterNumber`     | `A disconnection takes no meter number`                                |
| 403    | Another zone's request                 | `This request isn't in your zone`                                      |
| 404    | No request with this id                | `Service request not found`                                            |
| 409    | Not `PENDING`                          | `This request is already approved` (or the status it has)              |
| 409    | The connection ended meanwhile         | `This connection has already ended`                                    |
| 409    | An active customer has the meter       | `This meter is on another connection`                                  |
| 409    | Another approved request has the meter | `This meter is held by another approved request`                       |
| 409    | No fee set for the type                | `No fee is set for this request type`                                  |
| 409    | Changed by someone else meanwhile      | `This request was just changed by someone else; refresh and try again` |

---

## Reject Service Request

`PATCH /api/v1/service-requests/:id/reject {…}` · Zone Manager

Rejects a `PENDING` request in the Zone Manager's zone with a reason the user sees, and returns it
with `user` and `reviewedBy`.

**Body**

| Field    | Type   | Rules                      |
| -------- | ------ | -------------------------- |
| `reason` | string | Required; 3–500 characters |

**Responses**

| Status | When                              | Message                                                                |
| ------ | --------------------------------- | ---------------------------------------------------------------------- |
| 200    | Success                           | `Service request rejected successfully`                                |
| 400    | Validation failed                 | `Validation of params failed` / `Validation of body failed`            |
| 403    | Another zone's request            | `This request isn't in your zone`                                      |
| 404    | No request with this id           | `Service request not found`                                            |
| 409    | Not `PENDING`                     | `This request is already approved` (or the status it has)              |
| 409    | Changed by someone else meanwhile | `This request was just changed by someone else; refresh and try again` |

---

## Service Fees

Whole taka, one per paid type. Approval copies the current fee onto the request, so a change only
affects requests approved after it.

## Get Service Fees

`GET /api/v1/service-fees` · Public

```json
[
  { "type": "CONNECTION", "amount": 1500, "updatedAt": "2026-11-28T12:00:00.000Z" },
  { "type": "MOVE", "amount": 1000, "updatedAt": "2026-11-28T12:00:00.000Z" },
  { "type": "METER_CHANGE", "amount": 800, "updatedAt": "2026-11-28T12:00:00.000Z" }
]
```

| Status | When    | Message                             |
| ------ | ------- | ----------------------------------- |
| 200    | Success | `Service fees fetched successfully` |

---

## Update Service Fee

`PATCH /api/v1/service-fees/:type {…}` · Admin

Sets the fee for `CONNECTION`, `MOVE` or `METER_CHANGE` and returns it. Written to the audit log.

**Body**

| Field    | Type    | Rules                    |
| -------- | ------- | ------------------------ |
| `amount` | integer | Required; 100–10000 taka |

**Responses**

| Status | When                     | Message                            |
| ------ | ------------------------ | ---------------------------------- |
| 200    | Success                  | `Service fee updated successfully` |
| 400    | `type` isn't a paid type | `Validation of params failed`      |
| 400    | Validation failed        | `Validation of body failed`        |
| 404    | No fee row for the type  | `No fee is set for this type`      |
