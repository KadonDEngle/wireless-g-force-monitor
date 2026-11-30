//import Chart from 'chart.js/auto'

let bluetooth_options = {
    filters: [
        {services: ["4fafc201-1fb5-459e-8fcc-c5c9c331914b"]}
    ]
}

const CHARACTERISTIC_UUID = "beb5483e-36e1-4688-b7f5-ea07361b26a8"
const SERVICE_UUID = "4fafc201-1fb5-459e-8fcc-c5c9c331914b"
const decoder = new TextDecoder(); // Defaults to 'utf-8'


let writer; // Variable for writing data over serial
let port;
const portEncoder = new TextEncoderStream();
const portDecoder = new TextDecoderStream();

let actualRpm = 0.0;
let mountRadiusCM = 14;

let currTime = prevTime = Date.now()
let sampleRates = []
const sampleLimit = 30

// Connect serial port and set up I/O loop
async function connect_Port() {
    port = await navigator.serial.requestPort()
    await port.open({ baudRate: 9600 });
    console.log(port)

    // Set up writing to USB for later
    // const portEncoder = new TextEncoderStream();
    portEncoder.readable.pipeTo(port.writable);
    writer = portEncoder.writable.getWriter();

    // Prepare to read from USB
    port.readable.pipeTo(portDecoder.writable);
    const reader = portDecoder.readable.getReader();

    // Continuosly read from USB and pull out complete messages
    let buffer = ""
    while (true) {
        try {
            while(true) {
                const { value, done } = await reader.read();
                if(value) {
                    buffer += value
                    const lines = buffer.split('\n');
                    buffer = lines.pop(); 
                    
                    for (const line of lines) {
                        const cleanLine = line.trim();
                        if (cleanLine) {
                            actualRpm = Number(cleanLine).toFixed(2)
                        }
                    }
                }
                if (done) {
                    console.log("HERE")
                    reader.releaseLock();              
                    break;
                }
            }
        } catch (error) {
            console.log(error)
        } finally {
            reader.releaseLock();
        }
    }
}

function connect_BLE() {
    console.log("BLE FUNC CALLED")
    navigator.bluetooth.requestDevice(bluetooth_options)
    .then((device) => {
        console.log("Device requested")
        device.addEventListener('gattserverdisconnected', bleDisconnected);
        return device.gatt.connect();
    })
    .then((server) => {
        console.log("Gatt connected")
        return server.getPrimaryService(SERVICE_UUID);
    })
    .then((service) => {
        console.log("Service found")
        return service.getCharacteristic(CHARACTERISTIC_UUID);
    })
    .then((characteristic) => {
        console.log("Characteristic opened")
        document.getElementsByClassName("cssButton").hidden = true
        characteristic.addEventListener('characteristicvaluechanged', sensorValueChanged)
        characteristic.startNotifications();
        bleConnected();
    })
    .catch((error) => {
        console.log("Connection error");
        console.log(error)
    })
}

function sensorValueChanged(event) {
    prevTime = currTime
    currTime = Date.now()
    const data = event.target.value
    const sensorData = decoder.decode(data);

    let values = sensorData.split(",")
    values.pop()

    updateSensorValues(values)
}

function startRecording() {
    // Toggle buttons

}

function stopRecording() {
    // Toggle buttons
}

function bleConnected() {
    // Toggle connected indicator
    let connectionBadge = document.getElementById("connectionBadge")
    connectionBadge.classList.add("connected")
    connectionBadge.classList.remove("disconnected")
    connectionBadge.textContent = "Device connected"
    // Toggle connect button
    let connectButton = document.getElementById("connectBtn");
    let portButton = document.getElementById("portBtn");
    toggleHidden(connectButton);
    toggleHidden(portButton);
    // Toggle Recording panel
    let recordPanel = document.getElementById("recordingPanel");
    toggleHidden(recordPanel);

}

function bleDisconnected() {
    // Toggle connected indicator
    let connectionBadge = document.getElementById("connectionBadge")
    connectionBadge.classList.add("disconnected")
    connectionBadge.classList.remove("connected")
    connectionBadge.textContent = "Device disconnected"
    // Toggle connect button
    let connectButton = document.getElementById("connectBtn");
    let portButton = document.getElementById("portBtn");
    toggleHidden(connectButton);
    toggleHidden(portButton);
    // Toggle Recording panel
    let recordPanel = document.getElementById("recordingPanel");
    toggleHidden(recordPanel);
}

//--------- Value update functions ---------//

function updateSensorValues(data) {
    // Update expected g-force
    const expectedGforce = calculateGfromRPM(actualRpm)
    document.getElementById("gForceCalculation").textContent = String(expectedGforce) + " G"
   
    // Update measured g-force
    let averageGforce = data.reduce((a, b) => Number(a) + Number(b), 0) / data.length;
    averageGforce = Number.parseFloat(averageGforce).toFixed(2)
    document.getElementById("gForceReading").textContent = String(averageGforce) + " G";

    // Update sample rate
    const sampleRate = calculateSampleRate(prevTime, currTime, data.length)
    document.getElementById("sampleRateReading").textContent = String(sampleRate) + " Hz"
    
    // Update actual RPM
    document.getElementById("rpmReading").textContent = String(actualRpm) + " RPM"

    // Calculate average % error
    const averageError = calculateError(data, expectedGforce)
    document.getElementById("errorReading").textContent = String(averageError) + " %"
}

async function updateRpm() {
    const newRpm = document.getElementById("rpmEntryBox").value

    if(writer) {
        try {
            await writer.write(String(newRpm) + "\n");
            console.log("Wrote new value of " + String(newRpm) + " RPM")
        } catch(error) {
            console.log(error)
        }
    }
    
}

function updateRadius(){
    mountRadiusCM = document.getElementById("radiusEntryBox").value
}


//--------- Calculation functions ---------//
function calculateSampleRate(previousDataTimestamp, currentDataTimestamp, numSamples) {
    const sampleRate = (currentDataTimestamp - previousDataTimestamp) / numSamples
    let sampleFreq;
    sampleRate < 1 ? sampleFreq = 0 : sampleFreq = 1000.0 / sampleRate ;

    if(sampleFreq > 1){
        sampleRates.push(sampleFreq)
    }
    
    sampleRates.length > sampleLimit ? sampleRates.shift() : null
    const averageSampleRate = sampleRates.reduce((a, b) => a + b, 0) / sampleRates.length

    return Number.parseFloat(averageSampleRate).toFixed(2)
}

function calculateGfromRPM(rpm) {
    let calculatedGforce = (((2 * Math.PI * rpm**2) / 60) * (mountRadiusCM / 1000)) / 9.81
    return Number.parseFloat(calculatedGforce).toFixed(2)
}

function calculateError(data, expectedGforce) {
    // Calculate error per sample
    let measuredError = []
    for (let i = 0; i < data.length; i++) {
        const error = (Math.abs(Number(data[i]) - expectedGforce) / expectedGforce);
        const percentError = error * 100;
        measuredError.push(percentError);
    }
    let averageError = measuredError.reduce((a,b) => a + b, 0) / measuredError.length
    return Number.parseFloat(averageError).toFixed(2)
}

function toggleHidden(element) {
    if (element.classList.contains("hidden")) {
        element.classList.remove("hidden");
    } else {
        element.classList.add("hidden");
    }
}
// TODO Add recording:
// - elapsed time
// - num samples
// - expected G and measured G
// - percent error
// - accumulated (averaged) error