import request from "supertest";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import bcrypt from "bcryptjs";
import { createApp } from "../app.js";
import { closeDb, getDb } from "../db.js";

const teacherSeeds = ["t1", "t2", "math-lecturer", "math-practice"];

let app: Awaited<ReturnType<typeof createApp>>;
let adminToken = "";
let adminSessionToken = "";
let scheduleId: number;
let copiedEntryId = 0;
let studentId = 0;
let adminSubjectId = 0;
let adminGroupId = 0;
let adminSubgroupId = 0;
let deanUserId = 0;
let deanToken = "";
let deanSessionToken = "";
let teacherToken = "";
let teacherSessionToken = "";
let teacherScheduleId = 0;
let pendingRequestId = 0;
let rejectedRequestId = 0;
let mnSharedSeminarId = 0;
let mn31SeminarId = 0;
let mn32SeminarId = 0;

beforeAll(async () => {
  process.env.JWT_SECRET = "test-secret";
  process.env.DB_FILE = ":memory:";
  app = await createApp();
});

afterAll(async () => {
  await closeDb();
});

describe("Auth and schedule flow", () => {
  it("registers admin user", async () => {
    const response = await request(app)
      .post("/auth/register")
      .send({
        username: "dean",
        password: "password123"
      });

    expect(response.statusCode).toBe(201);
    expect(response.body).toMatchObject({ username: "dean", role: "admin" });

    const db = await getDb();
    const hashedTeacherPassword = await bcrypt.hash("test-password", 10);
    for (const username of teacherSeeds) {
      await db.run(
        `INSERT INTO users (username, password, role, groupId) VALUES (?, ?, 'teacher', NULL)`,
        username,
        hashedTeacherPassword
      );
    }
  });

  it("logs in admin and returns token", async () => {
    const response = await request(app)
      .post("/auth/login")
      .send({ username: "dean", password: "password123" });

    expect(response.statusCode).toBe(200);
    expect(response.body.token).toBeDefined();
    expect(typeof response.body.sessionToken).toBe("string");
    expect(typeof response.body.sessionExpiresAt).toBe("string");
    adminToken = response.body.token;
    adminSessionToken = response.body.sessionToken;
  });

  it("refreshes admin session", async () => {
    const response = await request(app)
      .post("/auth/refresh")
      .send({ sessionToken: adminSessionToken });

    expect(response.statusCode).toBe(200);
    expect(response.body.token).toBeDefined();
    expect(typeof response.body.sessionToken).toBe("string");
    expect(response.body.sessionToken).not.toBe(adminSessionToken);
    adminToken = response.body.token;
    adminSessionToken = response.body.sessionToken;
  });

  it("creates base academic fixtures", async () => {
    const groupResponse = await request(app)
      .post("/admin/groups")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: "МН-3", displayName: "МН-3" });

    expect(groupResponse.statusCode).toBe(201);
    expect(groupResponse.body).toMatchObject({ code: "МН-3", displayName: "МН-3" });
  expect(typeof groupResponse.body.id).toBe("number");

    const subgroups = [
      { name: "МН-31", position: 1 },
      { name: "МН-32", position: 2 }
    ];

    for (const subgroup of subgroups) {
      const subgroupResponse = await request(app)
        .post(`/admin/groups/${groupResponse.body.code}/subgroups`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send(subgroup);

      expect(subgroupResponse.statusCode).toBe(201);
      expect(subgroupResponse.body).toMatchObject(subgroup);
    }

    const csGroupResponse = await request(app)
      .post("/admin/groups")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: "CS-101", displayName: "CS-101" });

    expect(csGroupResponse.statusCode).toBe(201);
  });

  it("creates a schedule entry", async () => {
    const response = await request(app)
      .post("/schedule")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        groupId: "CS-101",
        subject: "Алгоритми",
        teacherId: "t1",
        classroom: "101",
        dayOfWeek: 1,
        timeSlot: "09:30-10:50",
        weekType: "variant1"
      });

    expect(response.statusCode).toBe(201);
    expect(response.body).toMatchObject({ subject: "Алгоритми" });
    scheduleId = response.body.id;
  });

  it("lists schedule entries", async () => {
    const response = await request(app)
      .get("/schedule")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(response.statusCode).toBe(200);
    expect(Array.isArray(response.body)).toBe(true);
    expect(response.body).toHaveLength(1);
  });

  it("updates a schedule entry", async () => {
    const response = await request(app)
      .put(`/schedule/${scheduleId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        groupId: "CS-101",
        subject: "Архітектура",
        teacherId: "t2",
        classroom: "202",
        dayOfWeek: 2,
        timeSlot: "12:40-14:00",
        weekType: "variant2"
      });

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({ subject: "Архітектура", teacherId: "t2" });
  });

  it("copies a week's schedule into another variant", async () => {
    const response = await request(app)
      .post("/schedule/copy-week")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        groupId: "CS-101",
        sourceWeekType: "variant2",
        targetWeekType: "variant1"
      });

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({ inserted: expect.any(Number), removed: expect.any(Number) });
    expect(response.body.inserted).toBeGreaterThan(0);
    expect(Array.isArray(response.body.entries)).toBe(true);

    const copied = response.body.entries.find(
      (entry: any) => entry.groupId === "CS-101" && entry.weekType === "variant1" && entry.subject === "Архітектура"
    );

    expect(copied).toBeTruthy();
    expect(copied.teacherId).toBe("t2");
    copiedEntryId = copied.id;
  });

  it("returns teacher suggestion based on previous schedule", async () => {
    const response = await request(app)
      .get("/schedule/suggestions/teacher")
      .set("Authorization", `Bearer ${adminToken}`)
      .query({ groupId: "CS-101", subject: "Архітектура" });

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({ teacherId: "t2", occurrences: expect.any(Number) });
    expect(response.body.occurrences).toBeGreaterThanOrEqual(1);
  });

  it("returns entry suggestion for new lessons", async () => {
    const response = await request(app)
      .get("/schedule/suggestions/entry")
      .set("Authorization", `Bearer ${adminToken}`)
      .query({
        groupId: "CS-101",
        weekType: "variant1",
        dayOfWeek: 2,
        timeSlot: "12:40-14:00"
      });

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      groupId: "CS-101",
      subject: "Архітектура",
      teacherId: "t2",
      classroom: "202"
    });
  });

  it("cleans up copied schedule entry", async () => {
    expect(copiedEntryId).toBeGreaterThan(0);

    const response = await request(app)
      .delete(`/schedule/${copiedEntryId}`)
      .set("Authorization", `Bearer ${adminToken}`);

    expect(response.statusCode).toBe(204);
    copiedEntryId = 0;
  });

  it("creates subgroups for all following variants", async () => {
    const subgroupResponse = await request(app)
      .post("/schedule")
      .query({ applyMode: "following" })
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        groupId: "МН-3",
        subject: "Вища математика",
        teacherId: "math-lecturer",
        classroom: "401",
        dayOfWeek: 3,
        timeSlot: "11:00-12:20",
        weekType: "variant1",
        subgroups: [
          {
            name: "МН-31",
            subject: "Вища математика (лекція)",
            teacherId: "math-lecturer",
            classroom: "401",
            lessonType: "lecture"
          },
          {
            name: "МН-32",
            subject: "Вища математика (лекція)",
            teacherId: "math-lecturer",
            classroom: "401",
            lessonType: "lecture"
          }
        ]
      });

    expect(subgroupResponse.statusCode).toBe(201);

    const listResponse = await request(app)
      .get("/schedule")
      .query({ groupId: "МН-3" })
      .set("Authorization", `Bearer ${adminToken}`);

    expect(listResponse.statusCode).toBe(200);
    expect(Array.isArray(listResponse.body)).toBe(true);
    expect(listResponse.body).toHaveLength(1);

    const [entry] = listResponse.body;
    expect(entry.weekType).toBe("variant1");
    expect(entry.subgroups).toBeDefined();
    expect(entry.subgroups).toHaveLength(2);
    const subgroupNames = entry.subgroups.map((item: any) => item.name).sort();
    expect(subgroupNames).toEqual(["МН-31", "МН-32"]);
  });

  it("creates shared seminars for subgroups", async () => {
    const response = await request(app)
      .post("/schedule")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        groupId: "МН-3",
        subject: "Лінійна алгебра",
        teacherId: "math-practice",
        classroom: "402",
        dayOfWeek: 4,
        timeSlot: "09:30-10:50",
        weekType: "variant1",
        lessonType: "seminar",
        subgroups: [
          {
            name: "МН-31",
            subject: "Лінійна алгебра (семінар)",
            teacherId: "math-practice",
            classroom: "402",
            lessonType: "seminar"
          },
          {
            name: "МН-32",
            subject: "Лінійна алгебра (семінар)",
            teacherId: "math-practice",
            classroom: "403",
            lessonType: "seminar"
          }
        ]
      });

    expect(response.statusCode).toBe(201);
    mnSharedSeminarId = response.body.id;
    expect(mnSharedSeminarId).toBeGreaterThan(0);
  });

  it("creates subgroup-only seminars", async () => {
    const mn31Response = await request(app)
      .post("/schedule")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        groupId: "МН-31",
        subject: "Лінійна алгебра (семінар)",
        teacherId: "math-practice",
        classroom: "312",
        dayOfWeek: 4,
        timeSlot: "11:00-12:20",
        weekType: "variant1",
        lessonType: "seminar"
      });

    expect(mn31Response.statusCode).toBe(201);
    mn31SeminarId = mn31Response.body.id;
    expect(mn31SeminarId).toBeGreaterThan(0);

    const mn32Response = await request(app)
      .post("/schedule")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        groupId: "МН-32",
        subject: "Лінійна алгебра (семінар)",
        teacherId: "math-practice",
        classroom: "313",
        dayOfWeek: 4,
        timeSlot: "12:40-14:00",
        weekType: "variant1",
        lessonType: "seminar"
      });

    expect(mn32Response.statusCode).toBe(201);
    mn32SeminarId = mn32Response.body.id;
    expect(mn32SeminarId).toBeGreaterThan(0);
  });

  it("returns combined schedule for subgroup requests", async () => {
    const response = await request(app)
      .get("/schedule")
      .query({ groupId: "МН-31" })
      .set("Authorization", `Bearer ${adminToken}`);

    expect(response.statusCode).toBe(200);
    expect(Array.isArray(response.body)).toBe(true);
    expect(response.body).toHaveLength(3);

    const lectureEntry = response.body.find((entry: any) => entry.lessonType === "lecture");
    expect(lectureEntry).toBeDefined();
    expect(lectureEntry.groupId).toBe("МН-3");

    const sharedSeminar = response.body.find(
      (entry: any) => entry.id === mnSharedSeminarId
    );
    expect(sharedSeminar).toBeDefined();
    expect(sharedSeminar.subgroups).toHaveLength(1);
    expect(sharedSeminar.subgroups[0].name).toBe("МН-31");

    const subgroupSeminar = response.body.find(
      (entry: any) => entry.id === mn31SeminarId
    );
    expect(subgroupSeminar).toBeDefined();
    expect(subgroupSeminar.groupId).toBe("МН-31");

    const foreignSubgroup = response.body.find(
      (entry: any) => entry.groupId === "МН-32" || entry.subgroups?.some((sg: any) => sg.name === "МН-32")
    );
    expect(foreignSubgroup).toBeUndefined();
  });

  it("returns full schedule for base group requests", async () => {
    const response = await request(app)
      .get("/schedule")
      .query({ groupId: "МН-3" })
      .set("Authorization", `Bearer ${adminToken}`);

    expect(response.statusCode).toBe(200);
    expect(Array.isArray(response.body)).toBe(true);
    expect(response.body).toHaveLength(4);

    const sharedSeminar = response.body.find((entry: any) => entry.id === mnSharedSeminarId);
    expect(sharedSeminar).toBeDefined();
    expect(sharedSeminar.subgroups).toHaveLength(2);

    const subgroupIds = Array.from(
      new Set(
        response.body
          .filter((entry: any) => entry.groupId !== "МН-3")
          .map((entry: any) => entry.groupId)
      )
    ).sort();
    expect(subgroupIds).toEqual(["МН-31", "МН-32"]);
  });

  it("imports schedule entries from JSON payload", async () => {
    const importGroupCode = "IMP-1";

    await request(app)
      .post("/admin/groups")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: importGroupCode, displayName: importGroupCode });

    const importResponse = await request(app)
      .post("/schedule/import")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        groups: [
          {
            sourceGroupId: "json-demo",
            targetGroupId: importGroupCode,
            clearExisting: true,
            entries: [
              {
                subject: "Історія України",
                teacherId: "t1",
                classroom: "105",
                dayOfWeek: 2,
                timeSlot: "08:00-09:20",
                weekType: "variant1",
                lessonType: "lecture"
              },
              {
                subject: "Історія України",
                teacherId: "t1",
                classroom: "105",
                dayOfWeek: 2,
                timeSlot: "09:30-10:50",
                weekType: "variant2",
                lessonType: "lecture"
              }
            ]
          }
        ]
      });

    expect(importResponse.statusCode).toBe(201);
    expect(importResponse.body).toMatchObject({ inserted: 2 });
    expect(Array.isArray(importResponse.body.entries)).toBe(true);
    const importedIds = importResponse.body.entries.map((entry: any) => entry.id);
    expect(importedIds).toHaveLength(2);

    const scheduleResponse = await request(app)
      .get("/schedule")
      .query({ groupId: importGroupCode })
      .set("Authorization", `Bearer ${adminToken}`);

    expect(scheduleResponse.statusCode).toBe(200);
    expect(scheduleResponse.body).toHaveLength(2);
    const subjects = scheduleResponse.body.map((entry: any) => entry.subject);
    expect(new Set(subjects)).toEqual(new Set(["Історія України"]));

    for (const id of importedIds) {
      await request(app)
        .delete(`/schedule/${id}`)
        .set("Authorization", `Bearer ${adminToken}`);
    }
  });

  it("deletes a schedule entry", async () => {
    const response = await request(app)
      .delete(`/schedule/${scheduleId}`)
      .set("Authorization", `Bearer ${adminToken}`);

    expect(response.statusCode).toBe(204);
  });
});

describe("Role restrictions", () => {
  let studentToken = "";
  let studentSessionToken = "";

  it("registers a student", async () => {
    const response = await request(app)
      .post("/auth/register")
      .send({
        username: "student",
        password: "password123"
      });

    expect(response.statusCode).toBe(201);
    expect(response.body).toMatchObject({ username: "student", role: "student", groupId: null });
    studentId = response.body.id;
    expect(typeof studentId).toBe("number");

    const deanRegisterResponse = await request(app)
      .post("/auth/register")
      .send({ username: "dean-user", password: "password123" });

    expect(deanRegisterResponse.statusCode).toBe(201);
    expect(deanRegisterResponse.body).toMatchObject({ role: "student" });
    deanUserId = deanRegisterResponse.body.id;

    const promoteDeanResponse = await request(app)
      .put(`/admin/users/${deanUserId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ role: "dean" });

    expect(promoteDeanResponse.statusCode).toBe(200);
    expect(promoteDeanResponse.body).toMatchObject({ role: "dean" });
  });

  it("logs in student", async () => {
    const response = await request(app)
      .post("/auth/login")
      .send({ username: "student", password: "password123" });

    expect(response.statusCode).toBe(200);
    studentToken = response.body.token;
    studentSessionToken = response.body.sessionToken;
    expect(typeof studentSessionToken).toBe("string");
  });

  it("forbids student from creating schedule entries", async () => {
    const response = await request(app)
      .post("/schedule")
      .set("Authorization", `Bearer ${studentToken}`)
      .send({
        groupId: "CS-101",
        subject: "Фізика",
        teacherId: "t3",
        classroom: "303",
        dayOfWeek: 3,
        timeSlot: "09:30-10:50",
        weekType: "variant2"
      });

    expect(response.statusCode).toBe(403);
  });
});

describe("Admin endpoints", () => {
  it("returns admin overview", async () => {
    const response = await request(app)
      .get("/admin/overview")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(response.statusCode).toBe(200);
    expect(Array.isArray(response.body.subjects)).toBe(true);
    expect(Array.isArray(response.body.groups)).toBe(true);
    expect(Array.isArray(response.body.subgroups)).toBe(true);
    expect(Array.isArray(response.body.teachers)).toBe(true);
    expect(Array.isArray(response.body.students)).toBe(true);
  });

  it("creates a subject via admin endpoints", async () => {
    const response = await request(app)
      .post("/admin/subjects")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Адмін тестовий", defaultLessonType: "lecture" });

    expect(response.statusCode).toBe(201);
    expect(response.body).toMatchObject({ name: "Адмін тестовий", defaultLessonType: "lecture" });
    adminSubjectId = response.body.id;
    expect(typeof adminSubjectId).toBe("number");
  });

  it("updates a subject via admin endpoints", async () => {
    const response = await request(app)
      .put(`/admin/subjects/${adminSubjectId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Адмін змінений", defaultLessonType: "seminar" });

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({ name: "Адмін змінений", defaultLessonType: "seminar" });
  });

  it("deletes a subject via admin endpoints", async () => {
    const response = await request(app)
      .delete(`/admin/subjects/${adminSubjectId}`)
      .set("Authorization", `Bearer ${adminToken}`);

    expect(response.statusCode).toBe(204);
    adminSubjectId = 0;
  });

  it("manages groups and subgroups via admin endpoints", async () => {
    const groupResponse = await request(app)
      .post("/admin/groups")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: "TEST-1", displayName: "TEST-1" });

    expect(groupResponse.statusCode).toBe(201);
    adminGroupId = groupResponse.body.id;
    expect(typeof adminGroupId).toBe("number");

    const subgroupCreate = await request(app)
      .post(`/admin/groups/${groupResponse.body.code}/subgroups`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "TEST-1A", position: 1 });

    expect(subgroupCreate.statusCode).toBe(201);
    adminSubgroupId = subgroupCreate.body.id;
    expect(typeof adminSubgroupId).toBe("number");

    const subgroupUpdate = await request(app)
      .put(`/admin/subgroups/${adminSubgroupId}`)
  .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "TEST-1B", position: 2 });

    expect(subgroupUpdate.statusCode).toBe(200);
    expect(subgroupUpdate.body).toMatchObject({ name: "TEST-1B", position: 2 });

    const subgroupDelete = await request(app)
      .delete(`/admin/subgroups/${adminSubgroupId}`)
  .set("Authorization", `Bearer ${adminToken}`);
    expect(subgroupDelete.statusCode).toBe(204);
    adminSubgroupId = 0;

    const groupDelete = await request(app)
      .delete(`/admin/groups/${adminGroupId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(groupDelete.statusCode).toBe(204);
    adminGroupId = 0;
  });

  it("updates and resets a student via admin endpoints", async () => {
    const updateResponse = await request(app)
      .put(`/admin/users/${studentId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ username: "student-renamed", groupId: "CS-101" });

    expect(updateResponse.statusCode).toBe(200);
    expect(updateResponse.body).toMatchObject({ username: "student-renamed", groupId: "CS-101" });

    const promoteResponse = await request(app)
      .put(`/admin/users/${studentId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ role: "teacher" });

    expect(promoteResponse.statusCode).toBe(200);
    expect(promoteResponse.body).toMatchObject({ role: "teacher", groupId: null });

    const demoteResponse = await request(app)
      .put(`/admin/users/${studentId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ role: "student", groupId: "CS-102" });

    expect(demoteResponse.statusCode).toBe(200);
    expect(demoteResponse.body).toMatchObject({ role: "student", groupId: "CS-102" });

    const resetResponse = await request(app)
      .post(`/admin/users/${studentId}/reset-password`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ password: "new-secret" });

    expect(resetResponse.statusCode).toBe(200);
    expect(resetResponse.body).toMatchObject({ id: studentId, password: "new-secret" });
  });

  it("returns audit log entries", async () => {
    const response = await request(app)
      .get("/admin/logs")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(response.statusCode).toBe(200);
    expect(Array.isArray(response.body)).toBe(true);
    expect(response.body.length).toBeGreaterThan(0);
    const hasReset = response.body.some(
      (entry: any) => entry.action === "reset_password" && Number(entry.entityId) === studentId
    );
    expect(hasReset).toBe(true);
    const hasRoleChange = response.body.some(
      (entry: any) => entry.action === "update" && entry.entityType === "user" && entry.details?.includes("role")
    );
    expect(hasRoleChange).toBe(true);
  });

  it("forbids dean from accessing admin endpoints", async () => {
    const loginResponse = await request(app)
      .post("/auth/login")
      .send({ username: "dean-user", password: "password123" });

    expect(loginResponse.statusCode).toBe(200);
    deanToken = loginResponse.body.token;
    deanSessionToken = loginResponse.body.sessionToken;
    expect(typeof deanSessionToken).toBe("string");

    const forbiddenResponse = await request(app)
      .get("/admin/overview")
      .set("Authorization", `Bearer ${deanToken}`);

    expect(forbiddenResponse.statusCode).toBe(403);
  });
});

describe("Teacher change request workflow", () => {
  it("logs in teacher user", async () => {
    const response = await request(app)
      .post("/auth/login")
      .send({ username: "math-lecturer", password: "test-password" });

    expect(response.statusCode).toBe(200);
    teacherToken = response.body.token;
    teacherSessionToken = response.body.sessionToken;
    expect(typeof teacherSessionToken).toBe("string");
  });

  it("finds teacher schedule entry", async () => {
    const response = await request(app)
      .get("/schedule")
      .query({ teacherId: "math-lecturer" })
      .set("Authorization", `Bearer ${teacherToken}`);

    expect(response.statusCode).toBe(200);
    const entries = response.body as Array<any>;
    expect(entries.length).toBeGreaterThan(0);
    teacherScheduleId = entries[0].id;
    expect(typeof teacherScheduleId).toBe("number");
  });

  it("creates a change request", async () => {
    const response = await request(app)
      .post("/schedule/change-requests")
      .set("Authorization", `Bearer ${teacherToken}`)
      .send({
        scheduleId: teacherScheduleId,
        changes: { classroom: "405" },
        note: "Просьба перенести в більшу аудиторію"
      });

    expect(response.statusCode).toBe(201);
    expect(response.body).toMatchObject({
      scheduleId: teacherScheduleId,
      status: "pending",
      changes: { classroom: "405" }
    });
    pendingRequestId = response.body.id;
  });

  it("rejects duplicate pending requests", async () => {
    const response = await request(app)
      .post("/schedule/change-requests")
      .set("Authorization", `Bearer ${teacherToken}`)
      .send({
        scheduleId: teacherScheduleId,
        changes: { classroom: "405" }
      });

    expect(response.statusCode).toBe(409);
  });

  it("lists teacher change requests", async () => {
    const response = await request(app)
      .get("/schedule/change-requests")
      .set("Authorization", `Bearer ${teacherToken}`);

    expect(response.statusCode).toBe(200);
    const hasPending = (response.body as Array<any>).some(
      (item) => item.id === pendingRequestId && item.status === "pending"
    );
    expect(hasPending).toBe(true);
  });

  it("allows admin to fetch pending change requests", async () => {
    const response = await request(app)
      .get("/schedule/change-requests")
      .query({ status: "pending" })
      .set("Authorization", `Bearer ${adminToken}`);

    expect(response.statusCode).toBe(200);
    const found = (response.body as Array<any>).find((item) => item.id === pendingRequestId);
    expect(found).toBeDefined();
  });

  it("approves a change request and updates the schedule", async () => {
    const response = await request(app)
      .post(`/schedule/change-requests/${pendingRequestId}/approve`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ resolutionNote: "Аудиторію підтверджено" });

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      id: pendingRequestId,
      status: "approved",
      resolutionNote: "Аудиторію підтверджено"
    });

    const scheduleResponse = await request(app)
      .get("/schedule")
      .query({ groupId: "МН-3" })
      .set("Authorization", `Bearer ${adminToken}`);

    expect(scheduleResponse.statusCode).toBe(200);
    const updated = (scheduleResponse.body as Array<any>).find(
      (entry) => entry.id === teacherScheduleId
    );
    expect(updated?.classroom).toBe("405");
  });

  it("shows approved status for teacher", async () => {
    const response = await request(app)
      .get("/schedule/change-requests")
      .set("Authorization", `Bearer ${teacherToken}`);

    expect(response.statusCode).toBe(200);
    const approved = (response.body as Array<any>).find((item) => item.id === pendingRequestId);
    expect(approved?.status).toBe("approved");
    expect(approved?.resolutionNote).toBe("Аудиторію підтверджено");
  });

  it("creates and rejects a follow-up request", async () => {
    const createResponse = await request(app)
      .post("/schedule/change-requests")
      .set("Authorization", `Bearer ${teacherToken}`)
      .send({
        scheduleId: teacherScheduleId,
        changes: { weekType: "variant2" },
        note: "Пропоную змінити тиждень"
      });

    expect(createResponse.statusCode).toBe(201);
    rejectedRequestId = createResponse.body.id;

    const rejectResponse = await request(app)
      .post(`/schedule/change-requests/${rejectedRequestId}/reject`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ resolutionNote: "План навантаження не дозволяє" });

    expect(rejectResponse.statusCode).toBe(200);
    expect(rejectResponse.body.status).toBe("rejected");

    const scheduleResponse = await request(app)
      .get("/schedule")
      .query({ groupId: "МН-3" })
      .set("Authorization", `Bearer ${adminToken}`);

    const entry = (scheduleResponse.body as Array<any>).find(
      (item) => item.id === teacherScheduleId
    );
    expect(entry?.weekType).toBe("variant1");
  });

  it("shows rejected status to the teacher", async () => {
    const response = await request(app)
      .get("/schedule/change-requests")
      .set("Authorization", `Bearer ${teacherToken}`);

    expect(response.statusCode).toBe(200);
    const rejected = (response.body as Array<any>).find((item) => item.id === rejectedRequestId);
    expect(rejected?.status).toBe("rejected");
    expect(rejected?.resolutionNote).toBe("План навантаження не дозволяє");
  });
});
