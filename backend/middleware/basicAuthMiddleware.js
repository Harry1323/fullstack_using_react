const basicAuthMiddleware = (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    res.setHeader("WWW-Authenticate", "Basic");
    return res.status(401).json({ error: "Authentication required" });
  }

  const auth = Buffer.from(authHeader.split(" ")[1], "base64")
    .toString()
    .split(":");
  const user = auth[0];
  const pass = auth[1];

  const validUser = process.env.MT940_USER;
  const validPass = process.env.MT940_PASS;

  if (!validUser || !validPass) {
    console.error("MT940 credentials not set in .env");
    return res.status(500).json({ error: "Server configuration error" });
  }

  if (user === validUser && pass === validPass) {
    next();
  } else {
    res.setHeader("WWW-Authenticate", "Basic");
    return res.status(401).json({ error: "Invalid credentials" });
  }
};

module.exports = basicAuthMiddleware;
