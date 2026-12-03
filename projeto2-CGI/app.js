import { loadShadersFromURLS, buildProgramFromSources, setupWebGL } from "../../libs/utils.js";
import { flatten, lookAt, ortho, perspective, vec3, normalMatrix } from "../../libs/MV.js";
import { node, leaf, find, count_primitives, draw, system, world_pos, reparent } from "./scenegraph.js";

import * as STACK from "../../libs/stack.js";
import * as CUBE from "../../libs/objects/cube.js";
import * as SPHERE from "../../libs/objects/sphere.js";
import * as CYLINDER from "../../libs/objects/cylinder.js";
import * as PYRAMID from "../../libs/objects/pyramid.js";
import * as TORUS from "../../libs/objects/torus.js";

/** @type {HTMLCanvasElement} */
let canvas;
/** @type {WebGL2RenderingContext} */
let gl;

const PRIMITIVES = { cube: CUBE, sphere: SPHERE, cylinder: CYLINDER, pyramid: PYRAMID, torus: TORUS };

//Constants defining colors used in the scene
const white = [0.93, 0.89, 0.84, 1];
const black = [0.08, 0.08, 0.08, 1];
const light_black = [0.2, 0.2, 0.2, 1];
const grey = [0.55, 0.5, 0.5, 1];
const blue = [0.1, 0.1, 0.3, 1];
const yellow = [0.85, 0.55, 0.15, 1];
const brown = [0.6, 0.45, 0.35, 1];
const soft_brown = [0.5, 0.36, 0.28, 1];
const silver = [0.72, 0.74, 0.8, 1];

//Constant defining all the wheel denominations
const WHEELS = ["front left", "front right", "center left", "center right", "back left", "back right"];

//Constant defining the control pannel shown in the screen
const CONTROLS = [
    ["w / s (hold)", "Drive forward / backward"],
    ["a / d (hold)", "Steer left / right"],
    ["x", "Straighten the wheels"],
    ["q / e (hold)", "Arm turret"],
    ["u / j (hold)", "Shoulder"],
    ["i / k (hold)", "Elbow"],
    ["o / l (hold)", "Wrist"],
    ["f / h (hold)", "Mast pan"],
    ["t / g (hold)", "Mast tilt"],
    ["p", "Close (grab) / open (release) the gripper"],
    ["0", "One view / four views"],
    ["1 / 2 / 3 / 4", "Front / left / top / fourth view"],
    ["7", "Next axonometric preset (isometric, dimetric, trimetric)"],
    ["9", "All views: parallel / perspective"],
    ["Arrow keys", "Fourth view: change θ and γ"],
    ["r", "Reset the zoom and the projection parameters"],
    ["Space", "Wireframe / solid / both"],
    ["Mouse wheel", "Zoom"],
];

//Matrix containing values for x, y and z axis as well as screen width and height,
//according to a specific view
const VIEWS = [
    [0, 0, 0, 10, 1, 0],  //front
    [0, -10, 0, 0, 1, 0],  //left
    [0, 0, 10, 0, 0, -1],  //top
    [0.5, 10, 8.5, 10, 1, 0],  //axonometric
];

//Matrix containing values for θ and γ according to specific projections
const PRESETS = [
    [45, 35.3],   //isometric
    [45, 48.6],   //dimetric
    [29.1, 50.6],   //trimetric
];

//Claw arm positions
const ARM_X = 0.86;
const ARM_Y = 0.55;
const ARM_Z = -0.2;

//Positions of jaws when the claw is open and closed
const GRIP_OPEN = 0.05;
const GRIP_CLOSE = -0.035;

//Instance variables defining: wheel roll angle, steering angle,
//number of rocks in the rover's bin and current view/projection (axonometric-isometric preview),
//and mode (full, wireframe of both)
let wheel_roll = 0;
let steer = 0;
let bin_count = 0;
let view = 3;
let preset = 0;
let mode = 0;

//Bariables defining theta and gamma angles for projections (setup as isometric)
let theta = PRESETS[0][0];
let gamma = PRESETS[0][1];

//Instance variables defining boolean values: "is the claw closed?",
//"are the four views toggled?", "are all perspectives toggled?" and 
//"is the claw holding a rock?"
let gripper_closed = false;
let all_perspectives = false;
let four_views = true;
let curr_rock = null;

let program;
let scene;
let zoom = 2.5;

// ---------------------------------------------------------------------------
// The scene. An example only, to show how a graph is built: a tile of
// ground and a small rover with an arm, which keys q and e turn. Replace it
// with the ground, the rocks and the rover.
// ---------------------------------------------------------------------------

/**
 * Builds the checkered tile ground
 * @param count the number of tiles
 * @param size the size of each tile
 * @returns the node containing all tiles
 */
function tiles(count, size)
{
    const tiles = [];
    const start = -(count * size) / 2 + size / 2;
    for (let i = 0; i < count; i++) {
        for (let j = 0; j < count; j++) {
            const color = (i + j) % 2 === 0 ? brown : soft_brown;
            tiles.push(leaf("tile [" + i + ", " + j + "]", "cube", color, {
                t: [start + i * size, -0.05, start + j * size],
                s: [size, 0.1, size]
            }));
        }
    }
    return node("tiles", {}, tiles);
}

//Limits a random generated number to 2 given values (high and low)
const rand = (lo, hi) => lo + Math.random() * (hi - lo);

/**
 * Generates a 'count' number of rocks scattered throughout the ground with various sizes
 * @param count the number of rocks
 * @returns a node containing all rocks in the program
 */
function rocks(count)
{
    const rocks = [];
    for (let i = 0; i < count; i++) {
        let x, z;
        do {
            x = rand(-35, 35);
            z = rand(-35, 35);
        } while (Math.hypot(x, z) < 2.5);

        let sx = rand(0.2, 0.4);
        let sy = rand(0.2, 0.4);
        let sz = rand(0.2, 0.4);

        rocks.push(leaf("rock " + i, "sphere", black, { t: [x, sy / 4, z], s: [sx / 2, sy / 2, sz / 2] }));
    }
    return node("rocks", {}, rocks);
}

/**
 * Generates two opposite dots (used for camera and light dots of rover).
 * @param name given name
 * @param color given color
 * @param x position
 * @param y position
 * @param z position
 * @param d depth
 * @param th thickness
 * @returns a node containing both bots
 */
function dots(name, color, x, y, z, d, th)
{
    return node(name, {}, [
        leaf("left", "cylinder", color, { t: [x, y, -z], r: [0, 0, 90], s: [d, th, d] }),
        leaf("right", "cylinder", color, { t: [x, y, z], r: [0, 0, 90], s: [d, th, d] }),
    ]);
}

/**
 * Generates two opposite rockers where the wheels are fixated on.
 * @param name given name
 * @param y position
 * @param z position
 * @param len length
 * @param th thickness
 * @returns a node containing both rockers
 */
function rockers(name, y, z, len, th)
{
    return node(name, {}, [
        leaf("left", "cube", grey, { t: [0, y, z], s: [len, th, th] }),
        leaf("right", "cube", grey, { t: [0, y, -z], s: [len, th, th] }),
    ]);
}

/**
 * Generates a wheel composed of tire, rim and two spokes.
 * The wheel has turning and spinning properties for commands.
 * @param name given name 
 * @param z position
 * @returns a node with the components of the wheel
 */
function wheel(name, z)
{
    return node(name, { t: [0, 0.25, z] }, [
        node(name + " steer", { r: [90, 0, 0] }, [
            node(name + " spin", {}, [
                leaf("tire", "cylinder", black, { s: [0.5, 0.16, 0.5] }),
                leaf("rim", "cylinder", grey, { s: [0.32, 0.162, 0.32] }),
                leaf("spoke 1", "cube", black, { r: [0, 0, 0], s: [0.32, 0.17, 0.03] }),
                leaf("spoke 2", "cube", black, { r: [0, 90, 0], s: [0.32, 0.17, 0.03] }),
            ])
        ])
    ]);
}

/**
 * Generates a pair of opposite wheels, used to avoid code repetition in build_scene.
 * @param name given name
 * @param x position
 * @returns a node with the wheels
 */
function wheel_pair(name, x)
{
    return node(name, { t: [x, 0, 0] }, [
        wheel(name + " left", 0.7),
        wheel(name + " right", -0.7),
    ]);
}

/**
 * Generates the empty trash bin of the rover, composed of four walls and a base.
 * @param name given name
 * @param x position
 * @param y position
 * @param z position
 * @param w width
 * @param h height
 * @param d depth
 * @returns a node with the bin
 */
function bin(name, x, y, z, w, h, d)
{
    const th = 0.03;
    return node(name, { t: [x, y, z] }, [
        leaf(name + "floor", "cube", yellow, { t: [0, th / 2, 0], s: [w - 2 * th, th, d - 2 * th] }),
        leaf(name + "front", "cube", yellow, { t: [0, h / 2, d / 2 - th / 2], s: [w, h, th] }),
        leaf(name + "back", "cube", yellow, { t: [0, h / 2, -d / 2 + th / 2], s: [w, h, th] }),
        leaf(name + "left", "cube", yellow, { t: [-w / 2 + th / 2, h / 2, 0], s: [th, h, d - 2 * th] }),
        leaf(name + "right", "cube", yellow, { t: [w / 2 - th / 2, h / 2, 0], s: [th, h, d - 2 * th] })
    ]);
}

/**
 * Generates a mast composed of base, pole and camera.
 * The camera itself has the two intended dots.
 * @param name given name
 * @param x position
 * @param z position
 * @param h height
 * @returns a node with the camera
 */
function mast(name, x, z, h)
{
    return node(name, { t: [x, 0.6, z] }, [
        leaf("base", "sphere", grey, { s: [0.1, 0.1, 0.1] }),
        leaf("pole", "cylinder", white, { t: [0, h / 2, 0], s: [0.04, h, 0.04] }),
        node("camera", { t: [0, h + 0.06, 0] }, [
            leaf("head", "cube", black, { s: [0.18, 0.12, 0.32] }),
            dots("camera dot", grey, 0.1, 0, 0.08, 0.055, 0.02),
        ])
    ]);
}

/**
 * Generates a solar pannel with characteristic line grid, tilted to a certain angle.
 * @param name given name
 * @param x position
 * @param y position
 * @param z position
 * @param w width
 * @param h height
 * @param d depth
 * @param cols number of columns
 * @param rows number of rows
 * @param tilt angle of the pannel
 * @returns a node the solar pannel
 */
function solar_panel(name, x, y, z, w, h, d, cols, rows, tilt)
{
    const line = 0.012;
    const lift = 0.01;
    const parts = [leaf("cells", "cube", blue, { s: [w, h, d] })];

    parts.push(leaf("frame L", "cube", silver, { t: [-w / 2 + line, h / 2, 0], s: [line * 2, lift, d] }));
    parts.push(leaf("frame R", "cube", silver, { t: [w / 2 - line, h / 2, 0], s: [line * 2, lift, d] }));
    parts.push(leaf("frame F", "cube", silver, { t: [0, h / 2, d / 2 - line], s: [w, lift, line * 2] }));
    parts.push(leaf("frame B", "cube", silver, { t: [0, h / 2, -d / 2 + line], s: [w, lift, line * 2] }));

    for (let i = 1; i < cols; i++)
        parts.push(leaf("col " + i, "cube", silver, { t: [-w / 2 + i * w / cols, h / 2, 0], s: [line, lift, d] }));
    for (let j = 1; j < rows; j++)
        parts.push(leaf("row " + j, "cube", silver, { t: [0, h / 2, -d / 2 + j * d / rows], s: [w, lift, line] }));

    return node(name, { t: [x, y + lift, z], r: [0, 0, tilt] }, parts);
}

/**
 * Generates two supports that go under the solar pannel.
 * @param name given name
 * @param x position
 * @param y position
 * @param z position
 * @param w width
 * @param d depth
 * @returns a node with both supports
 */
function supports(name, x, y, z, w, d)
{
    const supports = [];
    supports.push(leaf("support L", "cylinder", grey, { t: [w * 0.35, -0.06, d / 4], s: [0.04, 0.40, 0.04] }));
    supports.push(leaf("support R", "cylinder", grey, { t: [w * 0.35, -0.06, - d / 4], s: [0.04, 0.40, 0.04] }));
    return node(name, { t: [x, y, z] }, supports);
}

/**
 * Generates the rover claw.
 * Includes "tool" node, representing the center of the claw for grabbing and releasing rocks.
 * @returns a node with the claw structure (base and jaws)
 */
function claw()
{
    return node("claw", { t: [0, 0.45, 0] }, [
        leaf("hand", "cube", black, { t: [0, 0.05, 0], s: [0.1, 0.05, 0.3] }),
        node("tool", { t: [0, 0.2, 0] }),
        node("jaw 1", { t: [0, 0, GRIP_OPEN] }, [
            leaf("jaw 1 shape", "cube", grey, { t: [0.01, 0.15, 0.05], s: [0.02, 0.15, 0.03] }),
        ]),
        node("jaw 2", { t: [0, 0, -GRIP_OPEN] }, [
            leaf("jaw 2 shape", "cube", grey, { t: [0.01, 0.15, -0.05], s: [0.02, 0.15, 0.03] }),
        ]),
    ]);
}

/**
 * Generates the rover forearm.
 * @returns a node with the arm structure (joint, forearm and claw)
 */
function lower_arm()
{
    return node("elbow", { t: [0, 0.65, 0], r: [0, 0, -145] }, [
        leaf("elbow joint", "sphere", grey, { s: [0.08, 0.08, 0.08] }),
        leaf("forearm", "cube", white, { t: [0, 0.250, 0], s: [0.05, 0.45, 0.05] }),
        claw("claw"),
    ]);
}

/**
 * Generates the rover arm.
 * @param x position
 * @param y position
 * @param z position
 * @returns a node with the arm structure (joint and rest)
 */
function arm(x, y, z)
{
    return node("arm", { t: [x, y, z] }, [
        leaf("arm joint", "sphere", grey, { s: [0.08, 0.08, 0.08] }),
        node("shoulder", { t: [0, 0, 0], r: [0, 0, -25] }, [
            leaf("upper arm", "cube", white, { t: [0, 0.315, 0], s: [0.05, 0.65, 0.05] }),
            lower_arm(),
        ]),
    ]);
}

/**
 * Build the complete scene (rover, ground and rocks).
 * @returns a node containing all components of the scene
 */
function build_scene()
{
    return node("root", {}, [
        tiles(40, 2),
        rocks(8),
        node("rover", { t: [0, 0, 0] }, [
            leaf("base", "cube", white, { t: [0, 0.5, 0], s: [1.5, 0.2, 1] }),
            dots("base dot", silver, 0.76, 0.55, 0.4, 0.07, 0.01),
            rockers("rocker", 0.38, 0.58, 1.2, 0.06),
            wheel_pair("front", 0.55),
            wheel_pair("center", 0.0),
            wheel_pair("back", -0.55),
            solar_panel("solar panel", -0.48, 0.67, 0, 1, 0.04, 1.3, 4, 5, 20),
            supports("supports", -0.47, 0.67, 0, 1, 1.3),
            leaf("exauster", "cylinder", grey, { t: [-0.8, 0.47, 0.35], r: [0, 0, 90], s: [0.1, 0.25, 0.1] }),
            bin("bin", 0.45, 0.6, -0.25, 0.4, 0.2, 0.4),
            mast("mast", 0.58, 0.35, 0.9),
            leaf("arm mount", "cylinder", black, { t: [ARM_X - 0.09, ARM_Y - 0.06, ARM_Z], r: [0, 90, 0], s: [0.2, 0.1, 0.2] }),
            arm(ARM_X, ARM_Y, ARM_Z),
        ])
    ]);
}

// ---------------------------------------------------------------------------
// Input. Keys that act while held (driving, steering, the joints) are kept in
// a set, and update() moves things by an amount proportional to the time
// that has passed, so that the speed does not depend on the frame rate or on
// the keyboard's repeat rate. Keys that act once go in on_key().
// ---------------------------------------------------------------------------

const held = new Set();
let help;
let labels = [];

/**
 * 
 */
function setup_help()
{
    const style = document.createElement("style");
    style.textContent =
        "#help { position: fixed; bottom: 10px; right: 10px; z-index: 10; border-collapse: collapse;" +
        "background: rgba(20, 20, 24, 0.8); color: #ddd; font: 12px/1.4 sans-serif;" +
        "pointer-events: none; user-select: none; }" +
        "#help th, #help td { padding: 3px 10px; text-align: left; border-bottom: 1px solid #333; }" +
        "#help code { background: #333; padding: 1px 5px; border-radius: 3px; }" +
        ".view-label { position: fixed; z-index: 10; padding: 2px 8px; margin: 6px;" +
        "background: rgba(20, 20, 24, 0.8); color: #ddd; font: 12px/1.4 sans-serif;" +
        "pointer-events: none; user-select: none; border-radius: 3px; }";
    document.head.appendChild(style);

    help = document.createElement("table");
    help.id = "help";
    help.innerHTML =
        "<tr><th>Input</th><th>Effect</th></tr>" +
        CONTROLS.map(([keys, effect]) => "<tr><td><code>" + keys + "</code></td><td>" + effect + "</td></tr>").join("");
    document.body.appendChild(help);

    for (let i = 0; i < 4; i++) {
        const l = document.createElement("div");
        l.className = "view-label";
        document.body.appendChild(l);
        labels.push(l);
    }
}

/**
 * 
 * @param rects 
 */
function update_labels(rects)
{
    const projection = all_perspectives ? "perspective" : "parallel";
    const views = ["Isometric", "Dimetric", "Trimetric"];

    const t = rad(theta), g = rad(gamma);
    const fx = Math.sqrt(1 - Math.sin(t) ** 2 * Math.cos(g) ** 2);
    const fy = Math.cos(g);
    const fz = Math.sqrt(1 - Math.cos(t) ** 2 * Math.cos(g) ** 2);
    const factors = "(" + fx.toFixed(2) + " : " + fy.toFixed(2) + " : " + fz.toFixed(2) + ")";

    const names = [
        "Front (" + projection + ")",
        "Left (" + projection + ")",
        "Top (" + projection + ")",
        "Axonometric - " + (all_perspectives ? "perspective" : views[preset]) +
            " θ = " + theta.toFixed(1) + "°, γ = " + gamma.toFixed(1) + "° " + factors,
    ];
    
    labels.forEach(l => l.style.display = "none");

    for (const [i, [x, y, w, h]] of rects) {
        const l = labels[i];
        l.textContent = names[i];
        l.style.display = "block";
        l.style.left = x + "px";
        l.style.top = (canvas.height - (y + h)) + "px";
    }
}

/**
 * Interpreter of single key click events.
 * @param key the pressed key
 */
function on_key(key)
{
    switch (key) {
        case '0':
            four_views = !four_views;
            break;
        case '1': case '2': case '3': case '4':
            view = Number(key) - 1;
            four_views = false;
            break;
        case '7':
            preset = (preset + 1 > 2) ? 0 : preset + 1;
            [theta, gamma] = PRESETS[preset];
            break;
        case '9':
            all_perspectives = !all_perspectives;
            break;
        case 'p':
            gripper_closed = !gripper_closed;
            if (gripper_closed && !curr_rock) grab();
            if (!gripper_closed && curr_rock) release();
            break;
        case 'r':
            preset = 0;
            [theta, gamma] = PRESETS[0];
            zoom = 2.5;
            break;
        case 'x':
            steer = 0;
            break;
        case '?':
            help.style.display = help.style.display === "none" ? "" : "none";
            break;
        case ' ':
            mode = (mode + 1) % 3;
            break;
    }
}

/**
 * 
 * @param dy 
 */
function on_wheel(dy) 
{
    zoom = Math.max(1, Math.min(60, zoom * (1 + dy / 1000)));
}

//
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * 
 * @param joint 
 * @param axis 
 * @param plus 
 * @param minus 
 * @param dt 
 * @param lo 
 * @param hi 
 * @param rate 
 */
function turn(joint, axis, plus, minus, dt, lo, hi, rate)
{
    if (lo === undefined) lo = -Infinity;
    if (hi === undefined) hi = Infinity;
    if (rate === undefined) rate = 45;
    const dir = (held.has(plus) ? 1 : 0) - (held.has(minus) ? 1 : 0);
    if (dir != 0) {
        joint.transform.rotation[axis] = clamp(joint.transform.rotation[axis] + dir * rate * dt, lo, hi);
    }
}

/**
 * 
 * @param rover 
 * @param dt 
 */
function dir_movements(rover, dt)
{
    const v = ((held.has('w') ? 1 : 0) - (held.has('s') ? 1 : 0)) * 1.5;
    const steer_dir = ((held.has('a') ? 1 : 0) - (held.has('d') ? 1 : 0));

    wheel_roll -= (v * dt / 0.25) * 180 / Math.PI;
    steer = clamp(steer + steer_dir * 45 * dt, -20, 20);

    for (const name of WHEELS) {
        find(rover, name + " spin").transform.rotation[1] = wheel_roll;
    }
    for (const name of ["front left", "front right"]) {
        find(rover, name + " steer").transform.rotation[1] = steer;
    }
    for (const name of ["back left", "back right"]) {
        find(rover, name + " steer").transform.rotation[1] = -steer;
    }

    const yaw = rover.transform.rotation[1] * Math.PI / 180;
    rover.transform.translation[0] += Math.cos(yaw) * v * dt;
    rover.transform.translation[2] -= Math.sin(yaw) * v * dt;

    const omega = v * Math.tan(steer * Math.PI / 180) / 0.55;
    rover.transform.rotation[1] += omega * dt * 180 / Math.PI;
}

/**
 * 
 * @returns 
 */
function jaw_target()
{
    if (!gripper_closed) return GRIP_OPEN;
    if (!curr_rock) return GRIP_CLOSE;
    const half = curr_rock.transform.scale[2] / 2;
    return clamp(half - 0.035, GRIP_CLOSE, GRIP_OPEN);
}

/**
 * 
 * @param jaw1 
 * @param jaw2 
 * @param dt 
 */
function jaw_movements(jaw1, jaw2, dt)
{
    const target = jaw_target();
    const cur = jaw1.transform.translation[2];
    const step = 0.1 * dt;
    const ag = cur < target ? Math.min(target, cur + step) : Math.max(target, cur - step);
    jaw1.transform.translation[2] = ag;
    jaw2.transform.translation[2] = -ag;
}

/**
 * 
 */
function grab()
{
    const tool = find(scene, "tool");
    const tp = world_pos(tool);

    let closest_rock = null;
    let closest_distance = 0.25;
    for (const rock of find(scene, "rocks").children) {
        const d = Math.hypot(...rock.transform.translation.map((v, i) => v - tp[i]));
        if (d < closest_distance) {
            closest_distance = d;
            closest_rock = rock;
        }
    }
    if (closest_rock) {
        reparent(closest_rock, tool);
        closest_rock.transform.translation = [0, 0, 0];
        curr_rock = closest_rock;
    }
}

/**
 * 
 */
function release()
{
    const tool = find(scene, "tool");
    const bin = find(scene, "bin");
    const tp = world_pos(tool);
    const bp = system(bin, tp);
    const r = curr_rock.transform.scale[1] / 2;

    if (Math.abs(bp[0]) < 0.2 && Math.abs(bp[2]) < 0.2) {
        const lim = 0.17 - Math.max(curr_rock.transform.scale[0], curr_rock.transform.scale[2]) / 2;
        reparent(curr_rock, bin);
        curr_rock.transform.translation = [clamp(bp[0], -lim, lim), 0.03 + r, clamp(bp[2], -lim, lim)];
        bin_count++;
    } else {
        reparent(curr_rock, find(scene, "rocks"));
        curr_rock.transform.translation = [tp[0], r, tp[2]];
    }
    curr_rock = null;
}

/**
 * Responsible for dealing with key holding events.
 * @param dt time interval 
 */
function update(dt)
{
    const rover = find(scene, "rover");
    dir_movements(rover, dt);

    const arm = find(rover, "arm");
    const shoulder = find(arm, "shoulder");
    const elbow = find(shoulder, "elbow");
    const claw = find(elbow, "claw");
    const camera = find(rover, "camera");

    turn(arm, 1, 'q', 'e', dt, -50, 50);
    turn(shoulder, 2, 'u', 'j', dt, -79, -10);
    turn(elbow, 2, 'i', 'k', dt, -150, 150);
    turn(claw, 1, 'o', 'l', dt, -180, 180);
    turn(camera, 1, 'f', 'h', dt, -90, 90);
    turn(camera, 2, 't', 'g', dt, -45, 45);

    const jaw1 = find(claw, "jaw 1");
    const jaw2 = find(claw, "jaw 2");
    jaw_movements(jaw1, jaw2, dt);

    if (held.has("ArrowLeft")) theta -= 60 * dt;
    if (held.has("ArrowRight")) theta += 60 * dt;
    if (held.has("ArrowUp")) gamma = clamp(gamma + 60 * dt, 10, 89);
    if (held.has("ArrowDown")) gamma = clamp(gamma - 60 * dt, 10, 89);
}

// ---------------------------------------------------------------------------

function resize()
{
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
}

function setup_input()
{
    const key_of = event => event.key.length == 1 ? event.key.toLowerCase() : event.key;
    window.addEventListener("keydown", (event) =>
    {
        if (!event.repeat) on_key(key_of(event));
        held.add(key_of(event));
    });
    window.addEventListener("keyup", (event) => held.delete(key_of(event)));
    window.addEventListener("blur", () => held.clear());
    canvas.addEventListener("wheel", (event) =>
    {
        on_wheel(event.deltaY);
        event.preventDefault();
    });
}

function setup(shaders)
{
    canvas = document.getElementById("gl-canvas");
    gl = setupWebGL(canvas);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1, 1);

    program = buildProgramFromSources(gl, shaders["flat.vert"], shaders["flat.frag"]);

    CUBE.init(gl);
    SPHERE.init(gl);
    CYLINDER.init(gl);
    PYRAMID.init(gl);
    TORUS.init(gl);

    scene = build_scene();
    console.log("Primitives in the scene: " + count_primitives(scene));

    resize();
    window.addEventListener("resize", resize);

    setup_input();
    setup_help();

    gl.clearColor(0.1, 0.1, 0.12, 1.0);
    gl.enable(gl.DEPTH_TEST);

    window.requestAnimationFrame(animate);
}

/**
 * 
 * @param primitive 
 * @param mv
 */
function draw_primitive(primitive, mv)
{
    gl.uniformMatrix4fv(gl.getUniformLocation(program, "u_mModelView"), false, flatten(mv));
    gl.uniformMatrix4fv(gl.getUniformLocation(program, "u_mNormals"), false, flatten(normalMatrix(mv)));
    const colour = gl.getUniformLocation(program, "u_color");
    const shape = PRIMITIVES[primitive.geometry];

    if (mode !== 1) {
        gl.uniform4fv(colour, primitive.colour);
        shape.draw(gl, program, gl.TRIANGLES);
    }

    if (mode !== 0) {
        gl.uniform4fv(colour, mode === 2 ? black : primitive.colour);
        shape.draw(gl, program, gl.LINES);
    }
}

/**
 * 
 * @returns 
 */
function view_rects()
{
    const w = canvas.width, h = canvas.height;
    if (!four_views) return [[view, [0, 0, w, h]]];
    const hw = w / 2, hh = h / 2;
    return [
        [0, [0, hh, hw, hh]],
        [1, [hw, hh, hw, hh]],
        [2, [0, 0, hw, hh]],
        [3, [hw, 0, hw, hh]],
    ];
}

/**
 * 
 * @param perspective_on 
 * @param aspect 
 * @param zoom 
 * @param distance 
 * @returns 
 */
function make_projection(perspective_on, aspect, zoom, distance)
{
    if (!perspective_on) return ortho(-aspect * zoom, aspect * zoom, -zoom, zoom, 1, 100);

    let fovy = 2 * Math.atan(zoom / distance) * 180 / Math.PI;
    fovy = Math.min(fovy, 120);
    return perspective(fovy, aspect, 1, 100);
}

//
const rad = d => d * Math.PI / 180;

let last_time;
function animate(time)
{
    window.requestAnimationFrame(animate);

    const dt = last_time === undefined ? 0 : (time - last_time) / 1000;
    last_time = time;
    update(dt);

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const pos = find(scene, "rover").transform.translation;
    gl.useProgram(program);

    const dist = 15;
    VIEWS[3] = [0.5, dist * Math.sin(rad(theta)) * Math.cos(rad(gamma)),
        0.5 + dist * Math.sin(rad(gamma)), dist * Math.cos(rad(theta)) * Math.cos(rad(gamma)), 1, 0];

    const rects = view_rects();
    update_labels(rects);

    for (const [i, [x, y, w, h]] of rects) {
        const v = VIEWS[i];
        gl.viewport(x, y, w, h);

        const aspect = w / h;
        const target = vec3(pos[0], v[0], pos[2]);
        const eye = vec3(pos[0] + v[1], v[2], pos[2] + v[3]);
        const V = lookAt(eye, target, vec3(0, v[4], v[5]));
        const distance = Math.hypot(v[1], v[2] - v[0], v[3]);
        const P = make_projection(all_perspectives, aspect, zoom, distance);

        gl.uniformMatrix4fv(gl.getUniformLocation(program, "u_mProjection"), false, flatten(P));

        STACK.loadMatrix(V);
        draw(scene, draw_primitive);
    }
    gl.useProgram(null);
}

loadShadersFromURLS(["flat.vert", "flat.frag"]).then(shaders => setup(shaders));
