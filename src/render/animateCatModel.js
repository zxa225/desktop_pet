/**
 * Procedural 3D pose / motion for hierarchical cat rig.
 * @param {import("three").Object3D} root
 * @param {string} action
 * @param {number} timeSec
 * @param {{ facing?: number, dragging?: boolean }} opts
 */
export function animateCatModel(root, action, timeSec, opts = {}) {
  const rig = root.userData.rig;
  if (!rig) return;

  const facing = opts.facing ?? 1;
  // facing: 1 = right (+X world after yaw), -1 = left
  root.rotation.y = facing >= 0 ? Math.PI / 2 : -Math.PI / 2;

  // reset soft defaults each frame then apply pose
  rig.body.rotation.set(0, 0, 0);
  rig.body.scale.set(1, 1, 1);
  rig.body.position.y = root.userData.base.bodyY;
  rig.head.rotation.set(0, 0, 0);
  rig.tail.rotation.set(0, 0, 0.4);
  if (rig.tailTip) rig.tailTip.rotation.set(0, 0, 0.3);
  for (const leg of [rig.legFL, rig.legFR, rig.legBL, rig.legBR]) {
    leg.rotation.set(0, 0, 0);
  }
  rig.earL.rotation.set(0, 0, 0);
  rig.earR.rotation.set(0, 0, 0);
  root.rotation.x = 0;
  root.rotation.z = 0;

  if (opts.dragging) {
    rig.body.position.y += 0.15;
    for (const leg of [rig.legFL, rig.legFR, rig.legBL, rig.legBR]) {
      leg.rotation.x = 0.6;
    }
    rig.tail.rotation.z = 1.2;
    root.rotation.z = facing >= 0 ? -0.15 : 0.15;
    return;
  }

  const t = timeSec;

  switch (action) {
    case "walk":
    case "run":
    case "feeder_rush":
    case "curious_check":
    case "aff_rub_feet": {
      const sp = action === "run" || action === "feeder_rush" ? 10 : action === "aff_rub_feet" ? 8 : 7;
      const a = Math.sin(t * sp);
      const b = Math.sin(t * sp + Math.PI);
      rig.legFL.rotation.x = a * 0.7;
      rig.legBR.rotation.x = a * 0.7;
      rig.legFR.rotation.x = b * 0.7;
      rig.legBL.rotation.x = b * 0.7;
      rig.body.position.y = root.userData.base.bodyY + Math.abs(Math.sin(t * sp)) * 0.04;
      rig.body.rotation.z = Math.sin(t * sp) * 0.05;
      rig.tail.rotation.z = 0.5 + Math.sin(t * sp * 0.5) * 0.35;
      if (action === "curious_check") rig.head.rotation.x = -0.25;
      if (action === "aff_rub_feet") {
        rig.head.rotation.y = Math.sin(t * 6) * 0.35;
        rig.body.rotation.y = Math.sin(t * 6) * 0.08;
      }
      break;
    }
    case "idle_sit":
    case "confront_forward":
    case "confront_stare": {
      // sit: fold hind legs, plant front
      rig.legBL.rotation.x = 1.15;
      rig.legBR.rotation.x = 1.15;
      rig.legFL.rotation.x = 0.15;
      rig.legFR.rotation.x = 0.15;
      rig.body.position.y = root.userData.base.bodyY - 0.12;
      rig.body.rotation.x = -0.2;
      rig.head.rotation.x = 0.15 + Math.sin(t * 1.5) * 0.03;
      rig.tail.rotation.z = 0.8 + Math.sin(t * 2) * 0.1;
      // breathe
      rig.body.scale.setScalar(1 + Math.sin(t * 2.2) * 0.012);
      if (action.startsWith("confront")) {
        rig.head.rotation.x = -0.1;
        rig.earL.rotation.z = 0.25;
        rig.earR.rotation.z = -0.25;
      }
      break;
    }
    case "idle_loaf": {
      for (const leg of [rig.legFL, rig.legFR, rig.legBL, rig.legBR]) {
        leg.rotation.x = 1.25;
      }
      rig.body.position.y = root.userData.base.bodyY - 0.18;
      rig.body.rotation.x = -0.05;
      rig.head.rotation.x = 0.05 + Math.sin(t * 1.8) * 0.02;
      break;
    }
    case "idle_stand": {
      rig.head.rotation.x = Math.sin(t * 1.6) * 0.04;
      rig.tail.rotation.z = 0.45 + Math.sin(t * 2.5) * 0.12;
      rig.body.scale.setScalar(1 + Math.sin(t * 2) * 0.01);
      break;
    }
    case "sleep": {
      root.rotation.z = facing >= 0 ? 1.15 : -1.15;
      rig.body.position.y = root.userData.base.bodyY - 0.05;
      for (const leg of [rig.legFL, rig.legFR, rig.legBL, rig.legBR]) {
        leg.rotation.x = 0.8;
      }
      rig.head.rotation.x = 0.35;
      rig.tail.rotation.z = 1.1;
      break;
    }
    case "aff_belly_up": {
      root.rotation.z = facing >= 0 ? Math.PI : -Math.PI;
      root.rotation.x = 0.15;
      rig.body.position.y = root.userData.base.bodyY * 0.2;
      for (const leg of [rig.legFL, rig.legFR, rig.legBL, rig.legBR]) {
        leg.rotation.x = -0.9 + Math.sin(t * 3 + leg.id) * 0.08;
      }
      // approximate unique phase
      rig.legFL.rotation.x = -0.9 + Math.sin(t * 3) * 0.1;
      rig.legFR.rotation.x = -0.85 + Math.sin(t * 3 + 1) * 0.1;
      rig.legBL.rotation.x = -1.0 + Math.sin(t * 3 + 2) * 0.1;
      rig.legBR.rotation.x = -0.95 + Math.sin(t * 3 + 3) * 0.1;
      rig.tail.rotation.z = -0.4;
      break;
    }
    case "groom": {
      rig.legBL.rotation.x = 1.0;
      rig.legBR.rotation.x = 1.0;
      rig.body.position.y = root.userData.base.bodyY - 0.1;
      rig.head.rotation.z = Math.sin(t * 8) * 0.35;
      rig.head.rotation.x = 0.5;
      rig.legFL.rotation.x = -0.4;
      break;
    }
    case "look_around": {
      rig.legBL.rotation.x = 1.1;
      rig.legBR.rotation.x = 1.1;
      rig.body.position.y = root.userData.base.bodyY - 0.12;
      rig.head.rotation.y = Math.sin(t * 1.2) * 0.7;
      break;
    }
    case "hint_lick_bowl":
    case "food_bully": {
      rig.legBL.rotation.x = 1.05;
      rig.legBR.rotation.x = 1.05;
      rig.body.position.y = root.userData.base.bodyY - 0.14;
      rig.body.rotation.x = 0.45;
      rig.head.rotation.x = 0.55 + Math.sin(t * 10) * 0.08;
      break;
    }
    case "hint_snack_box": {
      // perched feel — body higher, slight crouch
      rig.body.position.y = root.userData.base.bodyY + 0.08;
      rig.legFL.rotation.x = 0.4;
      rig.legFR.rotation.x = 0.4;
      rig.legBL.rotation.x = 0.9;
      rig.legBR.rotation.x = 0.9;
      rig.head.rotation.x = -0.2;
      break;
    }
    case "swat": {
      rig.legBL.rotation.x = 1.0;
      rig.legBR.rotation.x = 1.0;
      rig.body.position.y = root.userData.base.bodyY - 0.1;
      rig.legFL.rotation.x = -1.1 + Math.sin(t * 14) * 0.5;
      rig.legFL.rotation.z = 0.4;
      break;
    }
    case "ambush_pounce": {
      rig.body.rotation.x = -0.45;
      rig.legFL.rotation.x = -0.8;
      rig.legFR.rotation.x = -0.8;
      rig.legBL.rotation.x = 0.9;
      rig.legBR.rotation.x = 0.9;
      rig.body.position.y = root.userData.base.bodyY + 0.1 + Math.abs(Math.sin(t * 6)) * 0.08;
      break;
    }
    case "litter_jump_up":
    case "litter_dismount": {
      rig.body.rotation.x = -0.4;
      rig.legFL.rotation.x = -0.75;
      rig.legFR.rotation.x = -0.75;
      rig.legBL.rotation.x = 0.85;
      rig.legBR.rotation.x = 0.85;
      rig.body.position.y = root.userData.base.bodyY + 0.08 + Math.abs(Math.sin(t * 6)) * 0.06;
      break;
    }
    case "litter_enter": {
      rig.body.rotation.x = 0.35;
      rig.head.rotation.x = 0.3;
      rig.body.position.y = root.userData.base.bodyY - 0.14;
      break;
    }
    case "litter_emerge": {
      const u = Math.min(1, Math.max(0, (t % 2) / 1.2));
      rig.body.position.y = root.userData.base.bodyY - 0.22 + u * 0.28;
      rig.body.rotation.x = -0.2 + u * 0.15;
      rig.legFL.rotation.x = -0.45;
      rig.legFR.rotation.x = -0.45;
      break;
    }
    case "litter_scratch":
    case "litter_no_cover": {
      // Right front paw scratching the rim while left front paw stays planted.
      const dig = Math.sin(t * 10);
      rig.body.position.y = root.userData.base.bodyY - 0.08;
      rig.body.rotation.x = -0.15;
      rig.head.rotation.x = 0.15;
      rig.legFR.rotation.x = -0.95 - dig * 0.55;
      rig.legFL.rotation.x = 0.1;
      rig.legBL.rotation.x = 0.8;
      rig.legBR.rotation.x = 0.8;
      break;
    }
    case "eaten_away": {
      rig.legBL.rotation.x = 1.1;
      rig.legBR.rotation.x = 1.1;
      rig.body.position.y = root.userData.base.bodyY - 0.12;
      rig.head.rotation.x = 0.25;
      rig.earL.rotation.z = 0.35;
      rig.earR.rotation.z = -0.35;
      rig.tail.rotation.z = 0.2;
      break;
    }
    default: {
      rig.head.rotation.x = Math.sin(t * 1.5) * 0.03;
      rig.tail.rotation.z = 0.45 + Math.sin(t * 2) * 0.1;
    }
  }
}
