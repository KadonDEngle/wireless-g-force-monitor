//import Chart from 'chart.js/auto'

let recordedValues;


const bluetooth_options = {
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

let recording = false
let deviceConnected = false
let portConnected = false
let chart;
let chartUpdateInterval = 500;
let chartLastUpdated;


let currTime = prevTime = Date.now()
let sampleRates = []
const sampleLimit = 30

// Connect serial port and set up I/O loop
async function connect_Port() {
    try {
        port = await navigator.serial.requestPort()
        await port.open({ baudRate: 9600 });
    } catch (error) {
        console.log(error)
    } finally {
        console.log("Test rig connected")
        toggleHidden(document.getElementById("portBtn"))
    }

    // Set up writing to USB for later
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
                            actualRpm = Number(cleanLine)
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
            // console.log(error)
        } finally {
            reader.releaseLock();
        }
    }
}

function connect_BLE() {
    console.log("BLE FUNC CALLED")
    try {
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
        }).then(() => {
            bleConnected()
            deviceConnected = true
        })
    } catch(error) {
        console.log("Connection error");
        console.log(error)
    }

    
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

function toggleRecording(button) {
    recording = !recording

    if(recording) {
        // reset values
        recordedValues = {
            numSamples: 0,
            measuredValues: [],
            expectedValues: [],
            averageMeasuredG: 0.0,
            averageExpectedG: 0.0,
            averageError: 0.0,
            startTime: Date.now(),
            currentTime: 0,
        }
        button.textContent = "End recording"
        document.getElementById("results").style.display = "none"
        initializeChart()
    } else {
        button.textContent = "Start recording"
        const results = calculatedRecordingResults()
        document.getElementById("resultTime").textContent = String(results.elapsedTime) + " seconds"
        document.getElementById("resultSamples").textContent = String(results.numSamples) + " samples logged"
        document.getElementById("resultRate").textContent = String(results.sampleRate) + " Hz"
        document.getElementById("resultMeasured").textContent =String(results.averageMeasuredG) + " Gs"
        document.getElementById("resultExpected").textContent = String(results.averageExpectedG) + " Gs"
        document.getElementById("resultError").textContent = String(results.averageError) + "%"
        
        document.getElementById("results").style.display = ""
    }
}

function bleConnected() {
    // Toggle connected indicator
    let connectionBadge = document.getElementById("connectionBadge")
    connectionBadge.classList.add("connected")
    connectionBadge.classList.remove("disconnected")
    connectionBadge.classList.remove("header")
    connectionBadge.textContent = "Device connected"
    // Toggle connect button
    let connectButton = document.getElementById("connectBtn");
    let portButton = document.getElementById("portBtn");
    toggleHidden(connectButton);
    //toggleHidden(portButton);
    // Toggle Recording panel
    let recordPanel = document.getElementById("recordingPanel");
    toggleHidden(recordPanel);
}

function bleDisconnected() {
    // Toggle connected indicator
    let connectionBadge = document.getElementById("connectionBadge")
    connectionBadge.classList.remove("connected")
    connectionBadge.classList.remove("header")
    connectionBadge.classList.add("disconnected")
    connectionBadge.textContent = "Device disconnected"
    if(deviceConnected) {
        deviceConnected = false
            // Toggle connect button
        let connectButton = document.getElementById("connectBtn");
        let portButton = document.getElementById("portBtn");
        toggleHidden(connectButton);
        toggleHidden(portButton);
        // Toggle Recording panel
        let recordPanel = document.getElementById("recordingPanel");
        toggleHidden(recordPanel);
    }
}

function initializeChart() {
    const chartElement = document.getElementById("myChart");
    toggleHidden(chartElement);
    chart = new Chart(chartElement, {
        type: 'line',
        data: {
        labels: [],
        datasets: [{
            label: 'Measured G-force',
            data: [],
            yAxisID: 'y'
        }, {
            label: 'Expected G-force',
            data: [],
            yAxisID: 'y'
        }, {
            label: 'Calculated Error',
            data: [],
            yAxisID: 'y1'
        }]
        },
        options: {
            animation: false, 
            scales: {
                x: {
                    title: {
                        display: true,
                        text: "Time Elapsed (s)",
                    }
                },
                y: {
                    title: {
                        display:true,
                        text: "G-force (G)",
                    },
                    position: "left", 
                    min: 0,
                    max: 5
                },
                y1: {
                    title: {
                        display:true,
                        text: "Error (%)",
                    },
                    position: "right",
                    min: 0.0,
                    max: 100.0
                }
            }
        }
    }
);
    chartLastUpdated = Date.now()
}

function updateChart(newAverageG, newExpectedG, newError, newTime) {
    const maxTimes = 30
    if(chart) {
        let measuredGData = chart.data.datasets[0].data
        let expectedGData = chart.data.datasets[1].data
        let errorData = chart.data.datasets[2].data

        chart.data.labels.push(newTime)
        measuredGData.push(newAverageG)
        expectedGData.push(newExpectedG)
        errorData.push(newError)
        if (chart.data.labels.length > maxTimes) {
            chart.data.labels.shift()
            measuredGData.shift()
            expectedGData.shift()
            errorData.shift()
        }

        if((currTime - chartLastUpdated) > chartUpdateInterval) {
            chart.update('none');
        }
    }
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

    if(recording) {
        recordedValues.currentTime = currTime
        recordedValues.elapsedTime = currTime - recordedValues.startTime
        recordedValues.numSamples += data.length
        recordedValues.measuredValues.push(averageGforce)
        recordedValues.expectedValues.push(expectedGforce)
        recordedValues.averageError = Number(averageError)
        updateChart(averageGforce, expectedGforce, Number(averageError), recordedValues.elapsedTime / 1000)
    }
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

// DON'T ROUND ANY NUMBERS BEFORE CALCULATING
function calculateGfromRPM(rpm) {
    let calculatedGforce = (((2 * Math.PI * rpm) / 60)**2 * (mountRadiusCM / 1000)) / 9.81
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

function calculatedRecordingResults() {
    const elapsedTime = (recordedValues.currentTime - recordedValues.startTime) / 1000
    const sampleRate = calculateSampleRate(recordedValues.currentTime, recordedValues.startTime, recordedValues.numSamples)
    let averageMeasuredG = recordedValues.measuredValues.reduce((a, b) => Number(a) + Number(b), 0) / recordedValues.measuredValues.length;
    averageMeasuredG = Number.parseFloat(averageMeasuredG).toFixed(2)

    let averageExpectedG = recordedValues.expectedValues.reduce((a, b) => Number(a) + Number(b), 0) / recordedValues.expectedValues.length;
    averageExpectedG = Number.parseFloat(averageExpectedG).toFixed(2)

    let measuredError = []
    for (let i = 0; i < recordedValues.measuredValues.length; i++) {
        const measuredValue = recordedValues.measuredValues[i]
        const expectedValue = recordedValues.expectedValues[i]
        const error = (Math.abs(Number(measuredValue) - Number(expectedValue)) / Number(expectedValue));
        const percentError = error * 100;
        measuredError.push(percentError);
    }
    let averageError = measuredError.reduce((a,b) => a + b, 0) / measuredError.length
    averageError = Number.parseFloat(averageError).toFixed(2)

    const results = {
        elapsedTime: elapsedTime,
        numSamples: recordedValues.numSamples,
        sampleRate: sampleRate,
        averageExpectedG: averageExpectedG,
        averageMeasuredG: averageMeasuredG,
        averageError: averageError
    }
    
    return results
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