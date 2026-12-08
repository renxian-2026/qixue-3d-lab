package com.qixue.lab;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** 班级管理：教师建班/花名册/邀请码，学生加入/退出。 */
@RestController
@RequestMapping("/api/classes")
public class ClassController {

    private final JdbcTemplate jdbc;
    private final AuthService auth;

    public ClassController(JdbcTemplate jdbc, AuthService auth) {
        this.jdbc = jdbc;
        this.auth = auth;
    }

    /** 教师创建班级。 */
    @PostMapping
    public Map<String, Object> create(@RequestAttribute("uid") long uid, @RequestBody Map<String, String> body) {
        requireTeacher(uid);
        String name = body.getOrDefault("name", "").trim();
        if (name.isEmpty()) return AuthService.error("请填写班级名称");
        if (name.length() > 32) return AuthService.error("班级名称过长");
        Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM classes WHERE teacher_uid=?", Integer.class, uid);
        if (count != null && count >= 20) return AuthService.error("班级数量已达上限（20 个）");
        String code = auth.newInviteCode();
        jdbc.update("INSERT INTO classes (teacher_uid, name, code) VALUES (?,?,?)", uid, name, code);
        Map<String, Object> resp = new HashMap<>();
        resp.put("ok", true);
        resp.put("class", classInfo(jdbc.queryForMap("SELECT * FROM classes WHERE teacher_uid=? AND code=?", uid, code)));
        return resp;
    }

    /** 我的班级列表：教师→自己创建的（含花名册）；学生→已加入的（含授课教师）。 */
    @GetMapping
    public Map<String, Object> list(@RequestAttribute("uid") long uid) {
        Map<String, Object> me = jdbc.queryForMap("SELECT role FROM users WHERE uid=?", uid);
        boolean teacher = "teacher".equals(me.get("role"));
        List<Map<String, Object>> classes = new ArrayList<>();
        String sql = teacher
                ? "SELECT * FROM classes WHERE teacher_uid=? ORDER BY id DESC"
                : "SELECT c.* FROM classes c JOIN class_members m ON m.class_id=c.id WHERE m.student_uid=? ORDER BY c.id DESC";
        for (Map<String, Object> c : jdbc.queryForList(sql, uid)) {
            Map<String, Object> info = classInfo(c);
            if (teacher) info.put("members", membersOf(((Number) c.get("id")).longValue()));
            else {
                Map<String, Object> t = jdbc.queryForMap("SELECT name, account FROM users WHERE uid=?", c.get("teacher_uid"));
                info.put("teacherName", t.get("name"));
                info.put("teacherAccount", t.get("account"));
            }
            classes.add(info);
        }
        Map<String, Object> resp = new HashMap<>();
        resp.put("classes", classes);
        return resp;
    }

    /** 学生凭邀请码加入班级。 */
    @PostMapping("/join")
    public Map<String, Object> join(@RequestAttribute("uid") long uid, @RequestBody Map<String, String> body) {
        requireStudent(uid);
        String code = body.getOrDefault("code", "").trim().toUpperCase();
        if (code.length() != 6) return AuthService.error("邀请码为 6 位字符");
        Map<String, Object> cls;
        try {
            cls = jdbc.queryForMap("SELECT * FROM classes WHERE code=?", code);
        } catch (org.springframework.dao.EmptyResultDataAccessException e) {
            return AuthService.error("邀请码不存在，请向老师确认");
        }
        long classId = ((Number) cls.get("id")).longValue();
        Integer dup = jdbc.queryForObject("SELECT COUNT(*) FROM class_members WHERE class_id=? AND student_uid=?", Integer.class, classId, uid);
        if (dup != null && dup > 0) return AuthService.error("你已在该班级中，无需重复加入");
        jdbc.update("INSERT INTO class_members (class_id, student_uid) VALUES (?,?)", classId, uid);
        Map<String, Object> resp = new HashMap<>();
        resp.put("ok", true);
        resp.put("className", cls.get("name"));
        return resp;
    }

    /** 学生退出班级（studentUid 传 me）；教师移出学生（传学生 uid，仅教师可操作）。 */
    @DeleteMapping("/{classId}/members/{studentUidOrMe}")
    public Map<String, Object> removeMember(@RequestAttribute("uid") long uid, @PathVariable long classId,
                                            @PathVariable String studentUidOrMe) {
        long target;
        if ("me".equalsIgnoreCase(studentUidOrMe)) {
            target = uid;   // 学生自助退出
        } else {
            requireTeacher(uid);
            checkOwner(classId, uid);
            try {
                target = Long.parseLong(studentUidOrMe);
            } catch (NumberFormatException e) {
                return AuthService.error("学号不合法");
            }
        }
        jdbc.update("DELETE FROM class_members WHERE class_id=? AND student_uid=?", classId, target);
        Map<String, Object> resp = new HashMap<>();
        resp.put("ok", true);
        return resp;
    }

    /** 教师重置邀请码（旧码失效）。 */
    @PostMapping("/{classId}/code/reset")
    public Map<String, Object> resetCode(@RequestAttribute("uid") long uid, @PathVariable long classId) {
        requireTeacher(uid);
        checkOwner(classId, uid);
        String code = auth.newInviteCode();
        jdbc.update("UPDATE classes SET code=? WHERE id=?", code, classId);
        Map<String, Object> resp = new HashMap<>();
        resp.put("ok", true);
        resp.put("code", code);
        return resp;
    }

    /** 教师重命名班级。 */
    @PutMapping("/{classId}")
    public Map<String, Object> rename(@RequestAttribute("uid") long uid, @PathVariable long classId, @RequestBody Map<String, String> body) {
        requireTeacher(uid);
        checkOwner(classId, uid);
        String name = body.getOrDefault("name", "").trim();
        if (name.isEmpty()) return AuthService.error("请填写班级名称");
        jdbc.update("UPDATE classes SET name=? WHERE id=?", name, classId);
        Map<String, Object> resp = new HashMap<>();
        resp.put("ok", true);
        return resp;
    }

    /** 教师解散班级。 */
    @DeleteMapping("/{classId}")
    public Map<String, Object> dismiss(@RequestAttribute("uid") long uid, @PathVariable long classId) {
        requireTeacher(uid);
        checkOwner(classId, uid);
        jdbc.update("DELETE FROM class_members WHERE class_id=?", classId);
        jdbc.update("DELETE FROM classes WHERE id=?", classId);
        Map<String, Object> resp = new HashMap<>();
        resp.put("ok", true);
        return resp;
    }

    /* ---------- 内部 ---------- */

    private void requireTeacher(long uid) {
        String role = jdbc.queryForObject("SELECT role FROM users WHERE uid=?", String.class, uid);
        if (!"teacher".equals(role)) throw new SecurityException("仅教师可执行此操作");
    }

    private void requireStudent(long uid) {
        String role = jdbc.queryForObject("SELECT role FROM users WHERE uid=?", String.class, uid);
        if (!"student".equals(role)) throw new SecurityException("仅学生可执行此操作");
    }

    private void checkOwner(long classId, long uid) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM classes WHERE id=? AND teacher_uid=?", Integer.class, classId, uid);
        if (n == null || n == 0) throw new SecurityException("班级不存在或不属于你");
    }

    private List<Map<String, Object>> membersOf(long classId) {
        String sql = """
                SELECT u.uid, u.account, u.name,
                       COUNT(r.slug)      AS course_count,
                       COALESCE(SUM(r.seconds),0) AS seconds,
                       m.joined_at
                FROM class_members m
                JOIN users u ON u.uid = m.student_uid
                LEFT JOIN records r ON r.uid = u.uid
                WHERE m.class_id=?
                GROUP BY u.uid, u.account, u.name, m.joined_at
                ORDER BY m.joined_at
                """;
        List<Map<String, Object>> rows = jdbc.queryForList(sql, classId);
        List<Map<String, Object>> list = new ArrayList<>();
        for (Map<String, Object> r : rows) {
            Map<String, Object> m = new HashMap<>();
            m.put("uid", ((Number) r.get("uid")).longValue());
            m.put("account", r.get("account"));
            m.put("name", r.get("name"));
            m.put("courseCount", ((Number) r.get("course_count")).intValue());
            m.put("seconds", ((Number) r.get("seconds")).longValue());
            list.add(m);
        }
        return list;
    }

    private static Map<String, Object> classInfo(Map<String, Object> c) {
        Map<String, Object> m = new HashMap<>();
        m.put("id", ((Number) c.get("id")).longValue());
        m.put("name", c.get("name"));
        m.put("code", c.get("code"));
        m.put("createdAt", String.valueOf(c.get("created_at")));
        return m;
    }
}
