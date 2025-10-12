import request from "supertest";
import { beforeEach, describe, expect, it, afterAll } from "vitest";
import { createApp } from "../app.js";
import { getDb, closeDb } from "../db.js";

let app: Awaited<ReturnType<typeof createApp>>;

beforeEach(async () => {
  process.env.JWT_SECRET = "test-secret";
  process.env.DB_FILE = ":memory:";
  app = await createApp();
});

describe("Stream lecture overlap rules", () => {
  it("allows overlap for stream lectures when same teacher and subject", async () => {
    // register admin
    await request(app).post("/auth/register").send({ username: "admin", password: "pass" });
    // ensure role=admin in db (assign admin for test)
    const db = await getDb();
    await db.run(`UPDATE users SET role = 'admin' WHERE username = ?`, "admin");
    const login = await request(app).post("/auth/login").send({ username: "admin", password: "pass" });
    const token = login.body.token as string;

    // seed teacher users so validateTeacherIds passes
    await db.run(`INSERT INTO users (username, password, role, groupId) VALUES (?, ?, 'teacher', NULL)`, "t1", "x");

    // create first entry with isStreamLecture = true
    const res1 = await request(app)
      .post("/schedule")
      .set("Authorization", `Bearer ${token}`)
      .send({ groupId: "G1", subject: "Math", teacherId: "t1", classroom: "R1", dayOfWeek: 1, timeSlot: "09:30-10:50", weekType: "variant1", isStreamLecture: true });
    expect(res1.statusCode).toBe(201);

    // create second entry same time, same teacher, same subject, also isStreamLecture -> should be allowed
    const res2 = await request(app)
      .post("/schedule")
      .set("Authorization", `Bearer ${token}`)
      .send({ groupId: "G2", subject: "Math", teacherId: "t1", classroom: "R1", dayOfWeek: 1, timeSlot: "09:30-10:50", weekType: "variant1", isStreamLecture: true });

    expect(res2.statusCode).toBe(201);
  });

  it("rejects stream overlap when classroom differs", async () => {
    await request(app).post("/auth/register").send({ username: "admin3", password: "pass" });
    const db = await getDb();
    await db.run(`UPDATE users SET role = 'admin' WHERE username = ?`, "admin3");
    const login = await request(app).post("/auth/login").send({ username: "admin3", password: "pass" });
    const token = login.body.token as string;

    await db.run(`INSERT INTO users (username, password, role, groupId) VALUES (?, ?, 'teacher', NULL)`, "t4", "x");

    const first = await request(app)
      .post("/schedule")
      .set("Authorization", `Bearer ${token}`)
      .send({
        groupId: "G6",
        subject: "Chemistry",
        teacherId: "t4",
        classroom: "R10",
        dayOfWeek: 3,
        timeSlot: "11:00-12:20",
        weekType: "variant1",
        isStreamLecture: true
      });
    expect(first.statusCode).toBe(201);

    const second = await request(app)
      .post("/schedule")
      .set("Authorization", `Bearer ${token}`)
      .send({
        groupId: "G7",
        subject: "Chemistry",
        teacherId: "t4",
        classroom: "R11",
        dayOfWeek: 3,
        timeSlot: "11:00-12:20",
        weekType: "variant1",
        isStreamLecture: true
      });

    expect(second.statusCode).toBe(409);
  });

  it("disallows overlap when not stream or teacher/subject differ", async () => {
    // register admin
    await request(app).post("/auth/register").send({ username: "admin2", password: "pass" });
    // ensure role=admin in db
    const db = await getDb();
    await db.run(`UPDATE users SET role = 'admin' WHERE username = ?`, "admin2");
    const login = await request(app).post("/auth/login").send({ username: "admin2", password: "pass" });

  const token = login.body.token as string;

  // seed teacher users
  await db.run(`INSERT INTO users (username, password, role, groupId) VALUES (?, ?, 'teacher', NULL)`, "t2", "x");
  await db.run(`INSERT INTO users (username, password, role, groupId) VALUES (?, ?, 'teacher', NULL)`, "t3", "x");

    // create a non-stream entry
    const res1 = await request(app)
      .post("/schedule")
      .set("Authorization", `Bearer ${token}`)
      .send({ groupId: "G3", subject: "Physics", teacherId: "t2", classroom: "R2", dayOfWeek: 2, timeSlot: "11:00-12:20", weekType: "variant1", isStreamLecture: false });
    expect(res1.statusCode).toBe(201);

    // attempt to create overlapping entry in same classroom/time -> should conflict
    const res2 = await request(app)
      .post("/schedule")
      .set("Authorization", `Bearer ${token}`)
      .send({ groupId: "G4", subject: "Physics", teacherId: "t2", classroom: "R2", dayOfWeek: 2, timeSlot: "11:00-12:20", weekType: "variant1", isStreamLecture: false });

    expect(res2.statusCode).toBe(409);

    // attempt to create overlapping stream lecture but different teacher -> should conflict
    const res3 = await request(app)
      .post("/schedule")
      .set("Authorization", `Bearer ${token}`)
      .send({ groupId: "G5", subject: "Physics", teacherId: "t3", classroom: "R2", dayOfWeek: 2, timeSlot: "11:00-12:20", weekType: "variant1", isStreamLecture: true });

    expect(res3.statusCode).toBe(409);
  });
});

afterAll(async () => {
  await closeDb();
});
