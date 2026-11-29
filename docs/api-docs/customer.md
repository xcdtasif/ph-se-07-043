# Customer

A **customer** is a user's electricity connection: the meter installed at an address in an area.
Users don't create or edit it directly: a completed [service request](service-request.md) does
(connection, move, meter change, disconnection). The active connection appears as `customer` in
the [user object](auth.md#user-object); customer endpoints elsewhere (such as
[Report Outage](outage.md#report-outage)) need one.

A user has at most one active connection, and a meter number is on at most one. Ending a
connection keeps its row as history with `endedAt` and `endReason`, and frees the meter for
someone else; reconnecting later creates a new row.

Zone Managers manage their zone's customers here: they correct an address within the same area
(a new place is a move request) and can disconnect a customer. Admins see every zone.

## Endpoints

`:name` is a path param, `?…` means query params and `{…}` means a request body. Details are in each section.

| Name                                        | Endpoint                                     | Access              |
| ------------------------------------------- | -------------------------------------------- | ------------------- |
| [Get Customers](#get-customers)             | `GET /api/v1/customers?…`                    | Zone Manager, Admin |
| [Correct Address](#correct-address)         | `PATCH /api/v1/customers/:id/address {…}`    | Zone Manager        |
| [Disconnect Customer](#disconnect-customer) | `PATCH /api/v1/customers/:id/disconnect {…}` | Zone Manager        |

Every endpoint can also answer:

| Status | When              | Message                                |
| ------ | ----------------- | -------------------------------------- |
| 401    | Token rejected    | See [Tokens](auth.md#tokens)           |
| 403    | Account is banned | `Your account has been banned`         |
| 403    | Not the role      | `You don't have permission to do this` |

## Customer Object

```json
{
  "id": "dc5768f1-6e24-47b4-afe3-5883d6fad08a",
  "address": "House 12, Road 4",
  "meterNumber": "100000000001",
  "createdAt": "2026-11-28T12:00:00.000Z",
  "updatedAt": "2026-11-28T12:00:00.000Z",
  "area": {
    "id": "e12c3955-a007-460d-8934-7b623ed1a1f7",
    "name": "Mirpur 10, Block C",
    "feeder": {
      "id": "7be0f72e-789e-439b-8851-18dadfc29eb5",
      "name": "Mirpur 10",
      "code": "MIR-F01",
      "zone": { "id": "6cd2da83-35ae-4e56-baf6-932ac2a01554", "name": "Mirpur" }
    }
  },
  "user": {
    "id": "720e8262-8a85-4aac-bb94-c5cd80c024d7",
    "name": "Customer 01",
    "email": "customer01@example.com",
    "phone": "01711000001"
  }
}
```

---

## Get Customers

`GET /api/v1/customers?…` · Zone Manager, Admin

Active customers in the Zone Manager's zone (an admin: every zone, or `zoneId`), by name, as
[customer objects](#customer-object). `meta` holds `page`, `limit` and `total`.

**Query params**

| Param    | Rules                                                       |
| -------- | ----------------------------------------------------------- |
| `search` | Optional; matches name, email, phone or meter number        |
| `areaId` | Optional; an area UUID                                      |
| `zoneId` | Optional; an admin's filter. A Zone Manager's own zone only |
| `page`   | Optional; default `1`                                       |
| `limit`  | Optional; 1–50, default `10`                                |

**Responses**

| Status | When                                  | Message                          |
| ------ | ------------------------------------- | -------------------------------- |
| 200    | Success                               | `Customers fetched successfully` |
| 400    | Validation failed                     | `Validation of query failed`     |
| 403    | Zone Manager, another zone's `zoneId` | `You can only see your own zone` |

---

## Correct Address

`PATCH /api/v1/customers/:id/address {…}` · Zone Manager

Fixes a customer's address within the same area, with no meter change and no fee, and returns the
[customer](#customer-object). Written to the audit log.

**Body**

| Field     | Type   | Rules                      |
| --------- | ------ | -------------------------- |
| `address` | string | Required; 5–200 characters |

**Example**

```json
{
  "address": "House 12/A, Road 4"
}
```

**Responses**

| Status | When                            | Message                                                     |
| ------ | ------------------------------- | ----------------------------------------------------------- |
| 200    | Success                         | `Address corrected successfully`                            |
| 400    | Validation failed               | `Validation of params failed` / `Validation of body failed` |
| 400    | Same as the address on record   | `That's the address already on record`                      |
| 403    | Another zone's customer         | `This customer isn't in your zone`                          |
| 404    | No active customer with this id | `Customer not found, or already disconnected`               |

---

## Disconnect Customer

`PATCH /api/v1/customers/:id/disconnect {…}` · Zone Manager

Ends a connection and returns the [customer](#customer-object) with `endedAt` and `endReason`. The
meter is freed, the customer's open service request is cancelled, and a checkout still open for it
is expired. Written to the audit log.

**Body**

| Field    | Type   | Rules                      |
| -------- | ------ | -------------------------- |
| `reason` | string | Required; 3–500 characters |

**Responses**

| Status | When                            | Message                                                     |
| ------ | ------------------------------- | ----------------------------------------------------------- |
| 200    | Success                         | `Customer disconnected successfully`                        |
| 400    | Validation failed               | `Validation of params failed` / `Validation of body failed` |
| 403    | Another zone's customer         | `This customer isn't in your zone`                          |
| 404    | No active customer with this id | `Customer not found, or already disconnected`               |
