# Module boundary

Phone /sale and desktop cloud-hold detail → sealed thin route adapters → one cloud-deferred-sale transaction primitive → existing SaleRecord/PaymentIntent + order-settlement-lock → existing cashier FRONT_ONLY producer → canonical V3 job → unchanged device/Local First effect boundary.

New API adapter accepts authenticated account or existing formally delegated POS device scope with no weak storeCode fallback. Payment body never supplies tenant/user/store authority. New panel owns only lightweight selection, explicit payment/recovery and order-scoped UNKNOWN; it does not rebuild carts, create sales on checkout, execute hardware or fabricate paid state. Existing direct-payment fallback handlers remain intact. Current executable mounting is withheld behind formal scope/freeze gate.
