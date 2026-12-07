using System.Diagnostics;
using System.Runtime.InteropServices;
using Windows.Devices.Bluetooth;
using Windows.Devices.Bluetooth.Advertisement;
using Windows.Storage.Streams;
using WPods.Core;
using WPods.Nearby;

namespace AirPods.Settings;

internal sealed class BleBatteryScan : IDisposable
{
    private const ushort AppleCompanyId = 0x004C;
    private readonly BluetoothLEAdvertisementWatcher _watcher = new()
    {
        ScanningMode = BluetoothLEScanningMode.Passive,
    };
    private readonly Stopwatch _elapsed = new();

    public BleBatterySamples Samples { get; } = new();
    public bool Aborted => _watcher.Status == BluetoothLEAdvertisementWatcherStatus.Aborted;
    public bool Finished => _elapsed.Elapsed >= TimeSpan.FromSeconds(30);

    public void Start()
    {
        using var prefix = new DataWriter();
        prefix.WriteByte(0x07);
        _watcher.AdvertisementFilter.Advertisement.ManufacturerData.Add(
            new BluetoothLEManufacturerData(AppleCompanyId, prefix.DetachBuffer()));
        _watcher.Received += OnReceived;
        _watcher.Start();
        _elapsed.Start();
    }

    private void OnReceived(BluetoothLEAdvertisementWatcher sender, BluetoothLEAdvertisementReceivedEventArgs args)
    {
        try
        {
            foreach (BluetoothLEManufacturerData section in args.Advertisement.GetManufacturerDataByCompanyId(AppleCompanyId))
            {
                if (section.Data.Length != Proximity.PayloadLength)
                {
                    continue;
                }
                using var reader = DataReader.FromBuffer(section.Data);
                byte[] payload = new byte[Proximity.PayloadLength];
                reader.ReadBytes(payload);
                Samples.Observe(args.BluetoothAddress, args.BluetoothAddressType == BluetoothAddressType.Random,
                    payload, args.Timestamp);
            }
        }
        catch (COMException error)
        {
            Log.Warn("ble", $"advertisement could not be read: {error.HResult:X8}");
        }
    }

    public void Dispose()
    {
        _watcher.Received -= OnReceived;
        if (_watcher.Status == BluetoothLEAdvertisementWatcherStatus.Started)
        {
            _watcher.Stop();
        }
    }
}
