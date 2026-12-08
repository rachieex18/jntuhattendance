import { query, cors } from '../api/_lib.js';

export default cors(async function handler(req, res) {
    try {
        const userId = req.query.userId || req.body.userId;
        if (!userId) return res.status(400).json({ error: 'Missing userId' });

        const numericUserId = parseInt(userId);

        if (req.method === 'GET') {
            const friendIdQuery = req.query.friendId;

            // Scenario A: Get detailed attendance of a specific friend
            if (friendIdQuery) {
                const numericFriendId = parseInt(friendIdQuery);

                // 1. Verify accepted friendship
                const { rows: friendship } = await query(
                    `SELECT status FROM friendships 
                     WHERE ((user_id = $1 AND friend_id = $2) OR (user_id = $2 AND friend_id = $1)) 
                       AND status = 'accepted'`,
                    [numericUserId, numericFriendId]
                );

                if (friendship.length === 0) {
                    return res.status(403).json({ error: 'You are not friends with this user.' });
                }

                // 2. Verify friend's privacy settings
                const { rows: friendRows } = await query(
                    'SELECT full_name, allow_friends_view, section FROM users WHERE id = $1',
                    [numericFriendId]
                );
                const friend = friendRows[0];
                if (!friend) return res.status(404).json({ error: 'Friend not found' });

                if (!friend.allow_friends_view) {
                    return res.status(200).json({ 
                        full_name: friend.full_name,
                        section: friend.section,
                        privacy_restricted: true 
                    });
                }

                // 3. Fetch friend's subjects (joining previous attendance)
                const { rows: subjects } = await query(
                    `SELECT s.*, 
                            COALESCE(p.conducted, 0) as previous_conducted, 
                            COALESCE(p.attended, 0) as previous_attended
                     FROM subjects s
                     LEFT JOIN previous_attendance p ON p.user_id = s.user_id AND p.subject_name = s.subject_name
                     WHERE s.user_id = $1 AND s.section = $2`,
                    [numericFriendId, friend.section]
                );

                // 4. Fetch friend's attendance records
                const { rows: attendance } = await query(
                    'SELECT * FROM attendance WHERE user_id = $1',
                    [numericFriendId]
                );

                return res.status(200).json({
                    full_name: friend.full_name,
                    section: friend.section,
                    subjects,
                    attendance
                });
            }

            // Scenario B: Get user's friends list and pending requests
            const { rows: friendships } = await query(
                `SELECT f.id as friendship_id, f.status, f.user_id, f.friend_id,
                        u1.id as sender_id, u1.full_name as sender_name, u1.roll_number as sender_roll, u1.section as sender_section,
                        u2.id as recipient_id, u2.full_name as recipient_name, u2.roll_number as recipient_roll, u2.section as recipient_section
                 FROM friendships f
                 JOIN users u1 ON f.user_id = u1.id
                 JOIN users u2 ON f.friend_id = u2.id
                 WHERE f.user_id = $1 OR f.friend_id = $1`,
                [numericUserId]
            );

            const formatted = friendships.map(f => {
                const isUserSender = f.user_id === numericUserId;
                const friendData = isUserSender 
                    ? { id: f.recipient_id, name: f.recipient_name, roll: f.recipient_roll, section: f.recipient_section }
                    : { id: f.sender_id, name: f.sender_name, roll: f.sender_roll, section: f.sender_section };

                return {
                    friendship_id: f.friendship_id,
                    status: f.status,
                    is_sender: isUserSender,
                    friend_id: friendData.id,
                    full_name: friendData.name,
                    roll_number: friendData.roll,
                    section: friendData.section
                };
            });

            return res.status(200).json(formatted);
        }

        if (req.method === 'POST') {
            const { action, friendId, query: searchQuery, friendshipId } = req.body;

            // Action 1: Search students
            if (action === 'search') {
                if (!searchQuery) return res.status(400).json({ error: 'Missing search query' });

                // Find user's section to prioritize in ordering
                const { rows: userRows } = await query('SELECT section FROM users WHERE id = $1', [numericUserId]);
                const userSection = userRows[0]?.section || '';

                const { rows: results } = await query(
                    `SELECT id, full_name, roll_number, section 
                     FROM users 
                     WHERE (full_name ILIKE $1 OR roll_number ILIKE $1 OR email ILIKE $1)
                       AND id != $2 AND verified = true
                     ORDER BY CASE WHEN section = $3 THEN 0 ELSE 1 END, full_name ASC`,
                    [`%${searchQuery}%`, numericUserId, userSection]
                );

                // Fetch friendship statuses with these users to display appropriate buttons
                const { rows: activeFriendships } = await query(
                    `SELECT id, user_id, friend_id, status FROM friendships 
                     WHERE user_id = $1 OR friend_id = $1`,
                    [numericUserId]
                );

                const mappedResults = results.map(r => {
                    const rel = activeFriendships.find(f => f.user_id === r.id || f.friend_id === r.id);
                    return {
                        ...r,
                        friendship: rel ? {
                            id: rel.id,
                            status: rel.status,
                            is_sender: rel.user_id === numericUserId
                        } : null
                    };
                });

                return res.status(200).json(mappedResults);
            }

            // Action 2: Send friend request
            if (action === 'send') {
                if (!friendId) return res.status(400).json({ error: 'Missing friendId' });
                const numericFriendId = parseInt(friendId);

                if (numericFriendId === numericUserId) {
                    return res.status(400).json({ error: 'You cannot add yourself as a friend' });
                }

                // Check for existing friendship
                const { rows: existing } = await query(
                    `SELECT id FROM friendships 
                     WHERE (user_id = $1 AND friend_id = $2) OR (user_id = $2 AND friend_id = $1)`,
                    [numericUserId, numericFriendId]
                );

                if (existing.length > 0) {
                    return res.status(400).json({ error: 'Friend request already exists or you are already friends' });
                }

                const { rows: inserted } = await query(
                    `INSERT INTO friendships (user_id, friend_id, status)
                     VALUES ($1, $2, 'pending') RETURNING *`,
                    [numericUserId, numericFriendId]
                );

                return res.status(200).json(inserted[0]);
            }

            // Action 3: Accept friend request
            if (action === 'accept') {
                if (!friendshipId) return res.status(400).json({ error: 'Missing friendshipId' });

                const { rows: updated } = await query(
                    `UPDATE friendships SET status = 'accepted', updated_at = NOW()
                     WHERE id = $1 AND friend_id = $2 RETURNING *`,
                    [parseInt(friendshipId), numericUserId]
                );

                if (updated.length === 0) {
                    return res.status(404).json({ error: 'Pending friend request not found' });
                }

                return res.status(200).json(updated[0]);
            }

            // Action 4: Reject friend request
            if (action === 'reject') {
                if (!friendshipId) return res.status(400).json({ error: 'Missing friendshipId' });

                const { rows: deleted } = await query(
                    `DELETE FROM friendships 
                     WHERE id = $1 AND friend_id = $2 RETURNING *`,
                    [parseInt(friendshipId), numericUserId]
                );

                if (deleted.length === 0) {
                    return res.status(404).json({ error: 'Pending friend request not found' });
                }

                return res.status(200).json({ message: 'Friend request rejected' });
            }

            // Action 5: Remove friend / cancel request
            if (action === 'remove') {
                if (!friendshipId) return res.status(400).json({ error: 'Missing friendshipId' });

                const { rows: deleted } = await query(
                    `DELETE FROM friendships 
                     WHERE id = $1 AND (user_id = $2 OR friend_id = $2) RETURNING *`,
                    [parseInt(friendshipId), numericUserId]
                );

                if (deleted.length === 0) {
                    return res.status(404).json({ error: 'Friendship not found' });
                }

                return res.status(200).json({ message: 'Friend removed' });
            }

            return res.status(400).json({ error: 'Invalid action' });
        }

        return res.status(405).json({ error: 'Method not allowed' });
    } catch (error) {
        console.error('Friends API Error:', error);
        return res.status(500).json({ error: 'Internal server error', details: error.message });
    }
});
