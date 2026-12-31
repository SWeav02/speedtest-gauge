// SPDX-License-Identifier: GPL-3.0-or-later

import Cairo from 'cairo';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const SpeedtestIndicator = GObject.registerClass(
class SpeedtestIndicator extends PanelMenu.Button {
    _init(extension) {
        super._init(0.5, 'Speedtest Gauge');
        this._extension = extension;
        this._proc = null;
        this._cancellable = null;

        // Gauge state
        this._phase = 'Idle';
        this._currentMbps = 0;
        this._downMbps = null;
        this._upMbps = null;
        this._pingMs = null;
        this._serverName = '';

        // Top-bar icon
        const gicon = Gio.icon_new_for_string(
            `${extension.path}/icons/speedometer-symbolic.svg`
        );
        this._icon = new St.Icon({
            gicon,
            style_class: 'system-status-icon',
        });
        this.add_child(this._icon);

        this._buildMenu();
    }

    _buildMenu() {
        const container = new St.BoxLayout({
            vertical: true,
            style: 'padding: 12px 16px; spacing: 10px; min-width: 260px;',
        });

        // Semicircular Cairo gauge
        this._gauge = new St.DrawingArea({
            width: 240,
            height: 145,
            x_align: Clutter.ActorAlign.CENTER,
        });
        this._gauge.connect('repaint', area => this._drawGauge(area));
        container.add_child(this._gauge);

        // Metrics row (Ping / Down / Up)
        const statsBox = new St.BoxLayout({
            x_expand: true,
            style: 'spacing: 12px;',
        });
        this._pingLabel = this._makeStatCol(statsBox, 'PING');
        this._downLabel = this._makeStatCol(statsBox, 'DOWNLOAD');
        this._upLabel = this._makeStatCol(statsBox, 'UPLOAD');
        container.add_child(statsBox);

        // Server info
        this._serverLabel = new St.Label({
            text: 'Click Run to test connection',
            x_align: Clutter.ActorAlign.CENTER,
            style: 'font-size: 11px; color: rgba(255,255,255,0.65);',
        });
        container.add_child(this._serverLabel);

        // Action row: Run/Stop button + Settings button
        const btnRow = new St.BoxLayout({
            x_expand: true,
            style: 'spacing: 8px; margin-top: 4px;',
        });

        this._runBtn = new St.Button({
            label: 'Run Speed Test',
            x_expand: true,
            style_class: 'button',
            style: 'padding: 6px 12px; font-weight: bold;',
        });
        this._runBtn.connect('clicked', () => {
            if (this._proc)
                this._stopTest();
            else
                this._startTest();
        });
        btnRow.add_child(this._runBtn);

        const prefsBtn = new St.Button({
            style_class: 'button',
            style: 'padding: 6px 10px; min-width: 32px;',
            y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({
                gicon: Gio.icon_new_for_string(`${this._extension.path}/icons/gear-symbolic.svg`),
                style_class: 'popup-menu-icon',
                icon_size: 16,
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            }),
        });
        prefsBtn.connect('clicked', () => {
            this.menu.close();
            this._extension.openPreferences();
        });
        btnRow.add_child(prefsBtn);

        container.add_child(btnRow);

        const menuItem = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
        });
        menuItem.add_child(container);
        this.menu.addMenuItem(menuItem);
    }

    _makeStatCol(parent, title) {
        const col = new St.BoxLayout({
            vertical: true,
            x_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
        });
        col.add_child(new St.Label({
            text: title,
            x_align: Clutter.ActorAlign.CENTER,
            style: 'font-size: 10px; font-weight: bold; color: rgba(255,255,255,0.55);',
        }));
        const val = new St.Label({
            text: '—',
            x_align: Clutter.ActorAlign.CENTER,
            style: 'font-size: 13px; font-weight: bold;',
        });
        col.add_child(val);
        parent.add_child(col);
        return val;
    }

    // Logarithmic mapping so 1–1000 Mbps all read cleanly on the arc
    _mbpsToFraction(mbps) {
        if (mbps <= 0)
            return 0;
        const maxLog = Math.log10(1001);
        return Math.min(1, Math.log10(mbps + 1) / maxLog);
    }

    _drawGauge(area) {
        const cr = area.get_context();
        const [w, h] = area.get_surface_size();
        const cx = w / 2;
        const cy = h - 24;
        const radius = Math.min(w / 2 - 18, h - 38);

        const startAngle = Math.PI;
        const endAngle = 2 * Math.PI;
        const frac = this._mbpsToFraction(this._currentMbps);
        const valueAngle = startAngle + frac * Math.PI;

        // Background track
        cr.setLineCap(Cairo.LineCap.ROUND);
        cr.setLineWidth(14);
        cr.setSourceRGBA(1, 1, 1, 0.15);
        cr.arc(cx, cy, radius, startAngle, endAngle);
        cr.stroke();

        // Active arc (blue for download/idle, purple for upload)
        if (frac > 0) {
            if (this._phase === 'Upload')
                cr.setSourceRGBA(0.68, 0.45, 0.98, 1.0);
            else
                cr.setSourceRGBA(0.25, 0.62, 0.98, 1.0);

            cr.arc(cx, cy, radius, startAngle, valueAngle);
            cr.stroke();
        }

        // Needle
        const nx = cx + (radius - 20) * Math.cos(valueAngle);
        const ny = cy + (radius - 20) * Math.sin(valueAngle);
        cr.setLineWidth(3);
        cr.setSourceRGBA(1, 1, 1, 0.9);
        cr.moveTo(cx, cy);
        cr.lineTo(nx, ny);
        cr.stroke();

        // Center pivot
        cr.arc(cx, cy, 5, 0, 2 * Math.PI);
        cr.fill();

        // Speed readout
        cr.setSourceRGBA(1, 1, 1, 0.95);
        cr.selectFontFace('Sans', Cairo.FontSlant.NORMAL, Cairo.FontWeight.BOLD);
        cr.setFontSize(22);
        const speedText = this._currentMbps > 0 ? this._currentMbps.toFixed(1) : '0.0';
        const ext = cr.textExtents(speedText);
        cr.moveTo(cx - ext.width / 2, cy - 28);
        cr.showText(speedText);

        // Phase / unit subtitle
        cr.setSourceRGBA(1, 1, 1, 0.65);
        cr.selectFontFace('Sans', Cairo.FontSlant.NORMAL, Cairo.FontWeight.NORMAL);
        cr.setFontSize(11);
        const subText = `${this._phase} (Mbps)`;
        const subExt = cr.textExtents(subText);
        cr.moveTo(cx - subExt.width / 2, cy - 12);
        cr.showText(subText);

        cr.$dispose();
    }

    _startTest() {
        this._phase = 'Starting';
        this._currentMbps = 0;
        this._pingLabel.text = '—';
        this._downLabel.text = '—';
        this._upLabel.text = '—';
        this._serverLabel.text = 'Selecting nearest server...';
        this._runBtn.label = 'Stop';
        this._gauge.queue_repaint();

        try {
            this._cancellable = new Gio.Cancellable();
            this._proc = Gio.Subprocess.new(
                [
                    'speedtest',
                    '--format=jsonl',
                    '--progress=yes',
                    '--accept-license',
                    '--accept-gdpr',
                ],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE
            );

            const stdout = new Gio.DataInputStream({
                base_stream: this._proc.get_stdout_pipe(),
                close_base_stream: true,
            });
            this._readNextLine(stdout);

            this._proc.wait_check_async(this._cancellable, (proc, res) => {
                try {
                    proc.wait_check_finish(res);
                } catch (e) {
                    if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        this._serverLabel.text = 'Error running speedtest CLI';
                } finally {
                    this._proc = null;
                    this._cancellable = null;
                    this._runBtn.label = 'Run Speed Test';
                    if (this._phase !== 'Done') {
                        this._phase = 'Idle';
                        this._gauge.queue_repaint();
                    }
                }
            });
        } catch (e) {
            this._serverLabel.text = 'speedtest binary not found';
            this._runBtn.label = 'Run Speed Test';
            this._proc = null;
        }
    }

    _readNextLine(stream) {
        stream.read_line_async(GLib.PRIORITY_DEFAULT, this._cancellable, (s, res) => {
            try {
                const [lineBytes] = s.read_line_finish_utf8(res);
                if (lineBytes === null)
                    return;

                this._handleJsonLine(lineBytes);
                this._readNextLine(stream);
            } catch (e) {
                // Stream closed or cancelled
            }
        });
    }

    _handleJsonLine(line) {
        let data;
        try {
            data = JSON.parse(line);
        } catch {
            return;
        }

        const toMbps = bytesPerSec => (bytesPerSec * 8) / 1e6;

        if (data.type === 'testStart' && data.server) {
            this._serverName = `${data.server.name} (${data.server.location})`;
            this._serverLabel.text = this._serverName;
        } else if (data.type === 'ping' && data.ping) {
            this._phase = 'Ping';
            this._pingMs = data.ping.latency;
            this._pingLabel.text = `${this._pingMs.toFixed(0)} ms`;
        } else if (data.type === 'download' && data.download) {
            this._phase = 'Download';
            this._currentMbps = toMbps(data.download.bandwidth);
            this._downLabel.text = `${this._currentMbps.toFixed(1)}`;
        } else if (data.type === 'upload' && data.upload) {
            this._phase = 'Upload';
            this._currentMbps = toMbps(data.upload.bandwidth);
            this._upLabel.text = `${this._currentMbps.toFixed(1)}`;
        } else if (data.type === 'result') {
            this._phase = 'Done';
            this._downMbps = toMbps(data.download.bandwidth);
            this._upMbps = toMbps(data.upload.bandwidth);
            this._pingMs = data.ping.latency;

            this._currentMbps = this._downMbps;
            this._pingLabel.text = `${this._pingMs.toFixed(0)} ms`;
            this._downLabel.text = `${this._downMbps.toFixed(1)} Mbps`;
            this._upLabel.text = `${this._upMbps.toFixed(1)} Mbps`;
        }

        this._gauge.queue_repaint();
    }

    _stopTest() {
        if (this._cancellable)
            this._cancellable.cancel();
        if (this._proc)
            this._proc.force_exit();
        this._proc = null;
        this._phase = 'Idle';
        this._serverLabel.text = 'Test cancelled';
        this._runBtn.label = 'Run Speed Test';
        this._gauge.queue_repaint();
    }

    destroy() {
        this._stopTest();
        super.destroy();
    }
});

export default class SpeedtestGaugeExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._settingsIds = [
            this._settings.connect('changed::panel-position', () => this._reposition()),
            this._settings.connect('changed::panel-index', () => this._reposition()),
        ];
        this._mountIndicator();
    }

    _mountIndicator() {
        const position = this._settings.get_string('panel-position');
        const index = this._settings.get_int('panel-index');
        this._indicator = new SpeedtestIndicator(this);
        Main.panel.addToStatusArea(this.uuid, this._indicator, index, position);
    }

    _reposition() {
        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }
        this._mountIndicator();
    }

    disable() {
        for (const id of this._settingsIds ?? [])
            this._settings.disconnect(id);
        this._settingsIds = [];
        this._settings = null;

        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }
    }
}
