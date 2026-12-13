# marketplace: environment variables

Both are optional. Added in the admin redesign, part 1 (Zinny decides who sells on the marketplace).

| Name | What it is | Default |
|---|---|---|
| `MARKETPLACE_SELLERS_EMAIL` | Where an institute's "Contact Zinny" button writes to about selling (Seller status, the paused banner). | `sellers@zinny.in` |
| `MARKETPLACE_SELLER_TERMS_URL` | The published Zinny seller terms (an `https://` address or a path on Zinny). The application's "I agree to the Zinny seller terms" links to it. | None: the words show without a link |
