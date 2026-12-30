BEGIN;
SET LOCAL ROLE mdz_owner_professional_network;
-- Poll definitions are updated under the post write lock and only before the first vote.
GRANT UPDATE(question,multiple,days,deadline) ON professional_network.feed_poll TO mdz_api_professional_network;
GRANT DELETE ON professional_network.feed_option TO mdz_api_professional_network;
COMMIT;
