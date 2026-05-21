import { describe, it, expect, vi, beforeEach } from "vitest"
import request from "supertest"
import app from "../src/app"
import { prisma } from "../src/lib/prisma"

describe("Auth", () => {
  beforeEach(async () => {
    // Clean up test user before each test
    await prisma.user.deleteMany({ where: { email: "test@mail.com" } })
  })

  it("registers user", async () => {
    const res = await request(app)
      .post("/api/v1/auth/register")
      .send({
        email: "test@mail.com",
        password: "Password1",
        name: "Test User 3"
      })

    expect(res.status).toBe(201)
    expect(res.body.success).toBe(true)
    expect(res.body.data).toHaveProperty("id")
    expect(res.body.data.email).toBe("test@mail.com")
    expect(res.body.data.name).toBe("Test User 3")
  })

  it("rejects registration with missing email", async () => {
    const res = await request(app)
      .post("/api/v1/auth/register")
      .send({
        password: "Password1"
      })

    expect(res.status).toBe(400)
    expect(res.body.success).toBe(false)
  })

  it("rejects registration with duplicate email", async () => {
    // First registration
    await request(app)
      .post("/api/v1/auth/register")
      .send({
        email: "test@mail.com",
        password: "Password1"
      })

    // Second registration with same email should fail
    const res = await request(app)
      .post("/api/v1/auth/register")
      .send({
        email: "test@mail.com",
        password: "Password2"
      })

    expect(res.status).toBe(400)
    expect(res.body.success).toBe(false)
  })
})