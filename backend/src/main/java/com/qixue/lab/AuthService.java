package com.qixue.lab;

import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/** 认证核心：加盐哈希、会话签发与校验。 */
@Service
public class AuthService {

    public static final long SESSION_DAYS = 7;
    private static final SecureRandom RNG = new SecureRandom();
    private static final String CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 去掉易混淆的 I/O/0/1

    private final JdbcTemplate jdbc;

    public AuthService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /* ---------- 密码 ---------- */

    public static String randomSalt() {
        byte[] b = new byte[8];
        RNG.nextBytes(b);
        return hex(b);
    }

    public static String hash(String salt, String password) {
        try {
            return hex(MessageDigest.getInstance("SHA-256").digest((salt + password).getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static String hex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    /** 生成 6 位班级邀请码（保证不与现有码冲突）。 */
    public String newInviteCode() {
        while (true) {
            StringBuilder sb = new StringBuilder(6);
            for (int i = 0; i < 6; i++) sb.append(CODE_CHARS.charAt(RNG.nextInt(CODE_CHARS.length())));
            String code = sb.toString();
            Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM classes WHERE code=?", Integer.class, code);
            if (n != null && n == 0) return code;
        }
    }

    /* ---------- 会话 ---------- */

    public String issueSession(long uid) {
        String token = UUID.randomUUID().toString();
        jdbc.update("INSERT INTO sessions (token, uid, expires_at) VALUES (?,?,?)", token, uid,
                Timestamp.from(Instant.now().plus(SESSION_DAYS, ChronoUnit.DAYS)));
        return token;
    }

    /** 校验 token，返回 uid；无效/过期返回 null。 */
    public Long uidOfToken(String token) {
        if (token == null || token.isBlank()) return null;
        try {
            return jdbc.queryForObject(
                    "SELECT uid FROM sessions WHERE token=? AND expires_at > NOW()", Long.class, token);
        } catch (EmptyResultDataAccessException e) {
            return null;
        }
    }

    public void dropSession(String token) {
        jdbc.update("DELETE FROM sessions WHERE token=?", token);
    }

    public Map<String, Object> userOf(long uid) {
        return jdbc.queryForMap("SELECT uid, role, account, name, must_change FROM users WHERE uid=?", uid);
    }

    /** 统一业务错误（HTTP 200 + error 字段，前端据此提示）。 */
    public static Map<String, Object> error(String message) {
        Map<String, Object> m = new HashMap<>();
        m.put("error", message);
        return m;
    }
}
