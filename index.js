const fs = require('fs');
const HID = require('node-hid');
const mqtt = require('mqtt');
const chalk = require('chalk')
require('dotenv').config();
const readline = require('readline');
const { QPIGS, QMOD, QPIGS2, QET, QLT, QED } = require("./query");

const DEBUG = process.env.DEBUG === "true";
let receptionFlag = false;

debug(`\n---------------------------------\n
    ██    ██ ██████  ███    ███ 
    ██    ██      ██ ████  ████ 
    ██    ██  █████  ██ ████ ██ 
     ██  ██  ██      ██  ██  ██ 
      ████   ███████ ██      ██ 
                            
         Voltronic 2 MQTT
---------------------------------\n`)

async function selectHIDDevice() {
    const devices = HID.devices();
    if (devices.length === 0) {
        console.error("No HID devices found");
        process.exit(1);
    }

    debug("No HID devices was provided, showing available HID devices:\n");
    devices.forEach((d, i) => {
        debug(`\t${i + 1}. ${d.manufacturer || 'Unknown'} - ${d.product || 'Unknown'} (vendorId=${d.vendorId}, productId=${d.productId})`);
    });

    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const ask = (q) => new Promise((res) => rl.question(q, res));
    const answer = await ask("\nSelect the device number to use: ");
    rl.close();

    const index = parseInt(answer) - 1;
    if (isNaN(index) || index < 0 || index >= devices.length) {
        debug("Invalid selection", "error");
        process.exit(1);
    }

    const chosen = devices[index];
    debug(`Selected: ${chosen.product || 'Unknown'} (vendorId=${chosen.vendorId}, productId=${chosen.productId})`, "success");
    return { vendorId: chosen.vendorId, productId: chosen.productId };
}

function debug(line, level = "log"){

    const levelColorAssoc = {
        log: "white",
        warning: "yellow",
        error: "red",
        success: "green",
        info: "blue"
    }

    const color = levelColorAssoc[level]
    console.log(chalk[color](line));
}

async function saveHIDToEnv(vendorId, productId) {
    let envContent = '';
    if (fs.existsSync('.env')) {
        envContent = fs.readFileSync('.env', 'utf8');
    }else{
        debug("\nLooks like there's no .env file here...hhh, fiiiine. I'll create one for you.", "warning")
        fs.writeFileSync('.env', `MQTT_CLIENT_ID=axpert\nMQTT_USERNAME=<MQTT_BROKER_USER>\nMQTT_PASSWORD=<MQTT_BROKER_PASS>\nMQTT_TOPIC=vtron/axpert\nMQTT_SERVER=<MQTT_SERVER_HOST>\nDEBUG=false`)
        debug("Done. FIll out the fields in the .env file and run this script again.\n", "success")
        process.exit(1)

    }

    const lines = envContent.split('\n').filter(line => !line.startsWith('HID_VENDOR_ID=') && !line.startsWith('HID_PRODUCT_ID='));
    lines.push(`HID_VENDOR_ID=${vendorId}`);
    lines.push(`HID_PRODUCT_ID=${productId}`);

    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const ask = (q) => new Promise((res) => rl.question(q, res));
    const answer = await ask("\nSave selected HID device to the .env file? [Y/n] ");
    rl.close();

    if (!answer || answer.toLowerCase() === 'y') {
        fs.writeFileSync('.env', lines.join('\n'));
        debug(`Saved HID device to .env (HID_VENDOR_ID=${vendorId}, HID_PRODUCT_ID=${productId})`, "info");
    }else{
        console.log("HID device save skipped...", "warning");
    }
}

(async () => {
    const vendorIdArg = parseInt(process.argv[2]);
    const productIdArg = parseInt(process.argv[3]);
    let hidInfo;

    if (vendorIdArg && productIdArg) {
        hidInfo = { vendorId: vendorIdArg, productId: productIdArg };
    } else if (process.env.HID_VENDOR_ID && process.env.HID_PRODUCT_ID) {
        hidInfo = {
            vendorId: parseInt(process.env.HID_VENDOR_ID),
            productId: parseInt(process.env.HID_PRODUCT_ID)
        };
        debug(`Using saved HID device: vendorId=${hidInfo.vendorId}, productId=${hidInfo.productId}`, "info");
    } else {
        hidInfo = await selectHIDDevice();
        await saveHIDToEnv(hidInfo.vendorId, hidInfo.productId);
    }

    const commands = ["QPIGS", "QMOD", "QPIGS2", "QET", "QLT", `QED${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`];

    const options = {
        clientId: process.env.MQTT_CLIENT_ID || 'axpert2mqtt',
        username: process.env.MQTT_USERNAME,
        password: process.env.MQTT_PASSWORD,
        topic: process.env.MQTT_TOPIC || 'axpert/mqtt',
        server: 'mqtt://' + process.env.MQTT_SERVER
    };

    const client = mqtt.connect(options.server, options);
    const device = new HID.HID(hidInfo.vendorId, hidInfo.productId);
    debug(`HID connected: vendorId=${hidInfo.vendorId}, productId=${hidInfo.productId}`, "success");

    let rx = "", output = {}, semaphore = 0;

    client.on('connect', () => debug('Connected to MQTT Broker', "success"));
    client.on('error', (err) => debug(`Error while trying to connect to the MQTT Broker [${err.code}]`, 'error'));
    client.on('close', () => debug('MQTT connection closed', 'error'));
    device.on('data', processData);
    device.on("error", (err) => debug(err, 'error'));

    function processData(data) {
        
        if(!receptionFlag && client.connected){
            debug('Receiving data', "success");
            receptionFlag = true;
        }

        rx += data;
        clearTimeout(processData.timeout);
        processData.timeout = setTimeout(harvest, 100);
    }

    function harvest() {
        if (rx.startsWith('(') && !rx.includes("NAK")) {
            if(DEBUG) debug('<=', rx)
            const target_parameters = [QPIGS, QMOD, QPIGS2, QET, QLT, QED];
            const values = rx.split(" ");
            const parameters = target_parameters[semaphore];
            if (parameters) {
                parameters.forEach((parameter, index) => {
                    output[parameter] = values[index] || "N/A";
                });
            }
            if (semaphore === commands.length - 1) {
                if(DEBUG) debug("All queries completed, restarting cycle...");
                mqttPub();
            }
            semaphore = (semaphore + 1) % commands.length;
        }
        rx = "";
        queryDevice();
    }

    function writeInChunks(buffer, chunkSize = 8) {
        if(DEBUG) debug(`Sending buffer with length ${buffer.length}`);
        for (let i = 0; i < buffer.length; i += chunkSize) {
            let chunk = buffer.slice(i, i + chunkSize);
            if (chunk.length < chunkSize) {
                const padding = Buffer.alloc(chunkSize - chunk.length, 0x00);
                chunk = Buffer.concat([chunk, padding]);
            }
            try {
                if(DEBUG) debug(`Sending chunk with length ${chunk.length}`);
                device.write(chunk);
            } catch (e) {
                debug(e);
            }
        }
    }

    function queryDevice() {
        const command = commands[semaphore];
        if(DEBUG) debug(`RUNNING QUERY: ${command}`);
        const bufToSend = calculateCRC16XModem(command);
        writeInChunks(bufToSend);
    }

    function calculateCRC16XModem(str) {
        let crc = 0x0000;
        for (let i = 0; i < str.length; i++) {
            crc ^= str.charCodeAt(i) << 8;
            for (let j = 0; j < 8; j++) {
                crc = (crc & 0x8000) ? (crc << 1) ^ 0x1021 : crc << 1;
            }
        }
        crc &= 0xffff;
        const dataBuf = Buffer.from(str, 'utf8');
        const crcBuf = Buffer.alloc(2);
        crcBuf.writeUInt16BE(crc, 0);
        const crBuf = Buffer.from('\r', 'utf-8');
        if(DEBUG) debug(`=> ${Buffer.concat([dataBuf, crcBuf, crBuf])}`);
        return Buffer.concat([dataBuf, crcBuf, crBuf]);
    }

    function healData() {
        const obj = { ...output };
        try {
            const numericFields = [
                'grid_voltage',
                'pv2_input_current',
                'total_generated_energy',
                'total_output_load_energy',
                'generated_energy_today'
            ];

            numericFields.forEach((key) => {
                if (obj[key]) {
                    obj[key] = obj[key].replace(/[^\d.]/g, '');
                } else {
                    obj[key] = "N/A";
                }
            });

            if (obj.working_mode) {
                const modeChar = obj.working_mode.charAt(1);
                obj.working_mode = modeChar === "L" ? "Utility"
                    : modeChar === "B" ? "Battery"
                    : "N/A";
            }

            for (const key in obj) {
                if (Object.hasOwnProperty.call(obj, key) && typeof obj[key] === 'string') {
                    obj[key] = obj[key].replace(/^0+(?=\d+(\.\d+)?$)/g, '').replace(/(?<=\.\d)0+$/g, '');
                }
            }

            ['total_generated_energy', 'total_output_load_energy'].forEach((key) => {
                let val = parseInt(obj[key], 10);
                if (!isNaN(val)) {
                    while (val % 100 !== 0) {
                        val = Math.floor(val / 10);
                    }
                    obj[key] = val.toString();
                }
            });

            ['device_status_2', 'solar_feed_to_grid_status', 'solar_feed_to_grid_power', 'set_country_customized_regulation'].forEach((key) => delete obj[key]);
            if(DEBUG) debug(obj);
        } catch (e) {
            debug(`There's something wrong with healData...${e}`);
        }
        return obj;
    }

    function mqttPub() {
        const readyToGo = healData();
        const message = JSON.stringify(readyToGo);
        client.publish(options.topic, message, (err) => {
            if (err) {
                console.error('Error while publishing message:', err);
            }
        });
    }

    queryDevice();
})();
