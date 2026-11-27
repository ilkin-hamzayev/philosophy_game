async function getProfile(req, res) {
    res.json({
        userId: req.userId
    });
}

module.exports = { getProfile };