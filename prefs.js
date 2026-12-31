// SPDX-License-Identifier: GPL-3.0-or-later

import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const POSITIONS = ['left', 'center', 'right'];

export default class SpeedtestGaugePreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage();
        const group = new Adw.PreferencesGroup({
            title: 'Top Bar Placement',
            description: 'Changes apply immediately.',
        });

        // Box selector (Left / Center / Right)
        const posRow = new Adw.ComboRow({
            title: 'Panel Box',
            model: Gtk.StringList.new(['Left', 'Center', 'Right']),
        });
        const currentPos = settings.get_string('panel-position');
        posRow.set_selected(Math.max(0, POSITIONS.indexOf(currentPos)));
        posRow.connect('notify::selected', row => {
            settings.set_string('panel-position', POSITIONS[row.get_selected()]);
        });
        group.add(posRow);

        // Index selector
        const idxRow = new Adw.SpinRow({
            title: 'Position Index',
            subtitle: '0 places it at the start of the selected box',
            adjustment: new Gtk.Adjustment({
                lower: 0,
                upper: 20,
                step_increment: 1,
                value: settings.get_int('panel-index'),
            }),
        });
        idxRow.connect('notify::value', row => {
            settings.set_int('panel-index', Math.round(row.get_value()));
        });
        group.add(idxRow);

        page.add(group);
        window.add(page);
    }
}
