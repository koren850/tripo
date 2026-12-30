// A booking and the day it is for: noted by the store, asked about when the place moves (lib/booking.ts).
import assert from "node:assert/strict";
import test from "node:test";
import { isBookingInDoubt } from "../../lib/booking.ts";
import { DatabaseSync } from "node:sqlite";
import { sqliteDb } from "../../worker/trip/db.ts";
import { createTrip } from "../../worker/trip/migrations.ts";
import { read, write } from "../../worker/trip/store.ts";

const actor = { id: "anna", name: "Anna", role: "owner" };
function trip() {
  const db = sqliteDb(new DatabaseSync(":memory:"));
  createTrip(db);
  const save = (mode, body) => {
    const done = write(db, { actor, col: "places", id: "cave", mode, body });
    assert.equal(done.error, undefined, done.message);
    return read(db, "places", "cave").data;
  };
  return save;
}
const cave = { name: "Wine cave", cat: "food", lat: 38.7, lng: -9.1 };

test("a booked place that moves is asked about, until somebody says that it is right", () => {
  const save = trip();
  save("create", { ...cave, day: "2027-04-12", time: "19:30" });
  let place = save("patch", { booked: true });
  assert.equal(place.bookedFor, "2027-04-12 19:30");
  assert.equal(isBookingInDoubt(place), false);
  place = save("patch", { day: "2027-04-13" });
  assert.equal(place.bookedFor, "2027-04-12 19:30", "still what was booked");
  assert.equal(isBookingInDoubt(place), true);
  assert.equal(isBookingInDoubt(save("patch", { day: "2027-04-12" })), false, "back on its day");
  assert.equal(isBookingInDoubt(save("patch", { time: "20:00" })), true, "another time");
  place = save("patch", { booked: true });
  assert.deepEqual([place.bookedFor, isBookingInDoubt(place)], ["2027-04-12 20:00", false], "said to be right");
  assert.equal(isBookingInDoubt(save("patch", { day: null, time: null })), true, "taken out of the plan");
  place = save("patch", { booked: false });
  assert.deepEqual(["bookedFor" in place, isBookingInDoubt(place)], [false, false]);
});

test("a place booked before bookedFor was noted is asked about too", () => {
  const save = trip();
  save("create", { ...cave, day: "2027-04-12" });
  save("restore", { ...cave, day: "2027-04-12", booked: true });
  const place = save("patch", { day: "2027-04-14" });
  assert.deepEqual([place.bookedFor, isBookingInDoubt(place)], ["2027-04-12", true]);
});

test("nothing is asked where nothing is known to differ", () => {
  const save = trip();
  save("create", { ...cave, booked: true });
  assert.equal(isBookingInDoubt(save("patch", { day: "2027-04-12" })), false, "booked before it had a day");
  assert.equal(isBookingInDoubt(save("patch", { time: "19:00" })), false, "the time is only added");
  assert.equal(isBookingInDoubt(save("patch", { day: "2027-04-13", done: true })), false, "it is over");
  assert.equal(isBookingInDoubt({ cat: "stay", booked: true, from: "2027-04-12" }), false);
});
