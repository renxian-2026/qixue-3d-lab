package com.qixue.lab;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** 认证接口：登录 / 注册 / 改密 / 登出 / 当前用户。 */
@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final JdbcTemplate jdbc;
    private final AuthService auth;

    public AuthController(JdbcTemplate jdbc, AuthService auth) {
        this.jdbc = jdbc;
        this.auth = auth;
    }

    /** 登录：学生=学号，教师=手机号。返回 status=ok|mustChange + token。 */
    @PostMapping("/login")
    public Map<String, Object> login(@RequestBody Map<String, String> body) {
        String role = body.getOrDefault("role", "").trim();
        String account = body.getOrDefault("account", "").trim();
        String password = body.getOrDefault("password", "");
        if (role.isEmpty() || account.isEmpty() || password.isEmpty())
            return AuthService.error("请填写完整账号与密码");

        Map<String, Object> user;
        try {
            user = jdbc.queryForMap("SELECT uid, role, account, name, salt, pwd_hash, must_change FROM users WHERE account=?", account);
        } catch (org.springframework.dao.EmptyResultDataAccessException e) {
            return AuthService.error(("student".equals(role) ? "该学号" : "该手机号") + "尚未注册");
        }
        if (!role.equals(user.get("role")))
            return AuthService.error("student".equals(role) ? "该账号不是学生，请切换到教师端登录" : "该账号不是教师，请切换到学生端登录");

        String hash = AuthService.hash((String) user.get("salt"), password);
        if (!hash.equals(user.get("pwd_hash")))
            return AuthService.error("密码不正确，请重新输入");

        long uid = ((Number) user.get("uid")).longValue();
        boolean mustChange = truthy(user.get("must_change"));
        String token = auth.issueSession(uid);

        Map<String, Object> resp = new HashMap<>();
        resp.put("status", mustChange ? "mustChange" : "ok");
        resp.put("token", token);
        resp.put("user", publicUser(user));
        return resp;
    }

    /** 自助注册：学生（学号+姓名）/ 教师（手机号+姓名）。 */
    @PostMapping("/register")
    public Map<String, Object> register(@RequestBody Map<String, String> body) {
        String role = body.getOrDefault("role", "").trim();
        String account = body.getOrDefault("account", "").trim();
        String name = body.getOrDefault("name", "").trim();
        String password = body.getOrDefault("password", "");
        if (!"student".equals(role) && !"teacher".equals(role)) return AuthService.error("身份不合法");
        if (account.isEmpty() || name.isEmpty()) return AuthService.error("请填写账号与姓名");
        if ("student".equals(role) && !account.matches("\\d{6,20}")) return AuthService.error("学号应为 6~20 位数字");
        if ("teacher".equals(role) && !account.matches("1\\d{10}")) return AuthService.error("手机号格式不正确");
        if (password.length() < 6) return AuthService.error("密码至少 6 位");

        String salt = AuthService.randomSalt();
        try {
            jdbc.update("INSERT INTO users (role, account, name, salt, pwd_hash, must_change) VALUES (?,?,?,?,?,0)",
                    role, account, name, salt, AuthService.hash(salt, password));
        } catch (DuplicateKeyException e) {
            return AuthService.error("该账号已被注册");
        }
        Map<String, Object> resp = new HashMap<>();
        resp.put("ok", true);
        return resp;
    }

    /** 修改密码（需登录；教师代改可后续扩展）。 */
    @PostMapping("/change-password")
    public Map<String, Object> changePassword(@RequestAttribute("uid") long uid, @RequestBody Map<String, String> body) {
        String newPassword = body.getOrDefault("newPassword", "");
        if (newPassword.length() < 6) return AuthService.error("新密码至少 6 位");
        Map<String, Object> user = jdbc.queryForMap("SELECT salt, pwd_hash FROM users WHERE uid=?", uid);
        if (AuthService.hash((String) user.get("salt"), newPassword).equals(user.get("pwd_hash")))
            return AuthService.error("新密码不能与当前密码相同");
        String salt = AuthService.randomSalt();
        jdbc.update("UPDATE users SET salt=?, pwd_hash=?, must_change=0 WHERE uid=?", salt, AuthService.hash(salt, newPassword), uid);
        // 改密后踢掉该用户所有旧会话
        jdbc.update("DELETE FROM sessions WHERE uid=?", uid);
        Map<String, Object> resp = new HashMap<>();
        resp.put("ok", true);
        return resp;
    }

    @PostMapping("/logout")
    public Map<String, Object> logout(@RequestHeader("Authorization") String header) {
        if (header != null && header.startsWith("Bearer ")) auth.dropSession(header.substring(7).trim());
        Map<String, Object> resp = new HashMap<>();
        resp.put("ok", true);
        return resp;
    }

    /** 当前登录用户信息。 */
    @GetMapping("/me")
    public Map<String, Object> me(@RequestAttribute("uid") long uid) {
        return publicUser(jdbc.queryForMap("SELECT uid, role, account, name, must_change FROM users WHERE uid=?", uid));
    }

    private static Map<String, Object> publicUser(Map<String, Object> row) {
        Map<String, Object> u = new HashMap<>();
        u.put("uid", ((Number) row.get("uid")).longValue());
        u.put("role", row.get("role"));
        u.put("account", row.get("account"));
        u.put("name", row.get("name"));
        u.put("mustChange", truthy(row.getOrDefault("must_change", 0)));
        return u;
    }

    /** MySQL TINYINT(1) 在 JDBC 里可能是 Boolean 或 Number，统一判断。 */
    private static boolean truthy(Object v) {
        if (v instanceof Boolean b) return b;
        if (v instanceof Number n) return n.intValue() != 0;
        return false;
    }

    @SuppressWarnings("unused")
    private static List<Object> unused() { return new ArrayList<>(); }
}
