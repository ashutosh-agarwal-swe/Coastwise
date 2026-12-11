// Sandbox mode: every ship and upgrade unlocked from the start, money topped up, no foreclosure, and it survives a save.
const check = require('./lib/check.cjs');
const Sim = require('../sim.js');
const s = Sim.create(777, { sandbox: true });
check(s.sandbox === true && s.money >= Sim.SANDBOX_MONEY, 'a sandbox company starts with unlimited money');
check(Object.values(Sim.SHIPS).every(S => Sim.unlockedAt(s, S.unlock)) && Sim.unlockedAt(s, Sim.DEEP_BERTH_UNLOCK), 'every ship and the deep-water berth are unlocked');
s.money = -5e9; for (let k = 0; k < Sim.TPD * Sim.DPM * 5; k++) Sim.tick(s);
check(!s.gameOver && s.money >= Sim.SANDBOX_MONEY, 'money is topped up monthly and the bank never forecloses');
const back = Sim.deserialize(Sim.serialize(s));
check(back.sandbox === true, 'sandbox mode survives a save and load');
const n = Sim.create(777);
check(!n.sandbox && !Sim.unlockedAt(n, 25000), 'a normal company is unchanged');
